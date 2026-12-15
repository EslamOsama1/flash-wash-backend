const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const express = require('express');
const router = require('./routes/whatsappRoutes');
const Chat = require('./models/WhatsAppConversation');
const Message = require('./models/WhatsAppMessage');
const { ingest, DAY } = require('./services/whatsappInbox');

test('isolated WhatsApp inbox', { timeout: 90000 }, async t => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wash-inbox-'));
    const listener = require('node:net').createServer();
    await new Promise(resolve => listener.listen(0, '127.0.0.1', resolve));
    const port = listener.address().port;
    listener.close();
    const host = '127.0.0.1:' + port;
    const db = spawn(process.env.MONGOD_BINARY || 'C:/Program Files/MongoDB/Server/9.0/bin/mongod.exe',
        ['--dbpath', dir, '--bind_ip', '127.0.0.1', '--port', String(port), '--replSet', 'inbox'],
        { windowsHide: true, stdio: 'ignore' });
    const app = express();
    app.use(router);
    const server = app.listen(0, '127.0.0.1');
    t.after(async () => {
        server.close();
        await mongoose.disconnect();
        if (db.exitCode === null) {
            const closed = require('node:events').once(db, 'exit');
            db.kill();
            await closed;
        }
        fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
    });
    const uri = 'mongodb://' + host + '/isolated';
    const client = await mongoose.mongo.MongoClient.connect(uri + '?directConnection=true');
    await client.db('admin').command({ replSetInitiate: { _id: 'inbox', members: [{ _id: 0, host }] } });
    await client.close();
    await mongoose.connect(uri + '?replicaSet=inbox');
    await Promise.all(Object.values(mongoose.models).map(model => model.init()));
    Object.assign(process.env, { WHATSAPP_VERIFY_TOKEN: 'verify', WHATSAPP_APP_SECRET: 'test',
        WHATSAPP_PHONE_NUMBER_ID: '123', JWT_SECRET: 'test', WHATSAPP_ACCESS_TOKEN: 'mock' });
    const local = fetch;
    const request = (url, options) => local('http://127.0.0.1:' + server.address().port + url, options);
    const api = (url, role = 'admin', data) => request('/conversations' + url, {
        headers: { authorization: 'Bearer ' + jwt.sign({ role, id: 'staff' }, 'test'), 'content-type': 'application/json' },
        method: data ? 'POST' : 'GET', body: JSON.stringify(data),
    });
    const event = value => ({ entry: [{ changes: [{ value: { metadata: { phone_number_id: '123' }, ...value } }] }] });
    const body = JSON.stringify(event({ messages: [{ id: 'in', from: '201000000000',
        timestamp: Math.floor(Date.now()/1000), type: 'text', text: { body: 'hello' } }] }), null, 2);
    const hook = signature => request('/webhook', { method: 'POST', body,
        headers: { 'content-type': 'application/json', 'x-hub-signature-256': 'sha256=' + signature } });
    const sign = value => crypto.createHmac('sha256', 'test').update(value).digest('hex');
    await t.test('verification and exact raw signature', async () => {
        const url = '/webhook?hub.mode=subscribe&hub.challenge=42&hub.verify_token=';
        assert.equal((await request(url + 'wrong')).status, 403);
        assert.equal(await (await request(url + 'verify')).text(), '42');
        assert.equal((await hook(sign(body.trim() + ' '))).status, 403);
        assert.equal(await Chat.countDocuments(), 0);
    });
    await t.test('concurrent webhook retries', async () => {
        const results = await Promise.all([hook(sign(body)), hook(sign(body))]);
        assert.deepEqual(results.map(r => r.status), [200, 200]);
        assert.equal((await Chat.findOne()).unread, 1);
        assert.equal(await Message.countDocuments(), 1);
    });
    await t.test('role checks', async () => {
        assert.equal((await request('/conversations')).status, 401);
        assert.equal((await api('', 'worker')).status, 403);
        for (const role of ['admin', 'operational_manager']) assert.equal((await api('', role)).status, 200);
    });
    const chat = await Chat.findOne();
    await t.test('search, read, unsupported messages and stale read protection', async () => {
        const read = '/' + chat.id + '/read';
        assert.equal((await api(read, 'admin', chat)).status, 204);
        assert.equal((await Chat.findById(chat.id)).unread, 0);
        const data = event({
            contacts: [{ wa_id: chat.phone, profile: { name: 'Customer' } }],
            messages: [{ id: 'image', from: chat.phone, type: 'image',
                timestamp: Math.floor(Date.now()/1000) + 1 }],
        });
        await ingest(data);
        await api(read, 'admin', chat);
        const [found] = await (await api('?q=customer')).json();
        assert.equal(found.unread, 1);
        assert.equal(found.lastMessage, 'رسالة غير مدعومة');
        assert.equal((await (await api('?q=010000')).json()).length, 1);
    });
    const url = '/' + chat.id + '/messages';
    const reply = { clientId: crypto.randomUUID(), text: 'hi' };
    const status = status => ingest(event({ statuses: [{ id: 'out', status }] }));
    const mock = t.mock.method(global, 'fetch', async () => {
        await status('delivered');
        return Response.json({ messages: [{ id: 'out' }] });
    });
    await t.test('reply, early status, replay and out-of-order updates', async () => {
        assert.equal((await api(url, 'admin', reply)).status, 201);
        assert.equal((await api(url, 'admin', reply)).status, 422);
        assert.equal(mock.mock.callCount(), 1);
        await status('sent');
        assert.equal((await Message.findOne({ metaId: 'out' })).status, 'delivered');
        await status('read');
        await status('read');
        assert.equal((await Message.findOne({ metaId: 'out' })).status, 'read');
        assert.equal((await (await api(url)).json()).messages.length, 3);
    });
    await t.test('failure and closed window', async () => {
        mock.mock.mockImplementation(async () => new Response(null, { status: 400 }));
        assert.equal((await api(url, 'admin', { ...reply, clientId: crypto.randomUUID() })).status, 502);
        assert.equal(await Message.countDocuments({ status: 'failed' }), 1);
        await Chat.updateOne({}, { lastIncoming: new Date(Date.now() - DAY) });
        assert.equal((await api(url, 'admin', { ...reply, clientId: crypto.randomUUID() })).status, 409);
        assert.equal(mock.mock.callCount(), 2);
    });
    await t.test('scheduled template, rating link and failed delivery webhook', async () => {
        const cron = require('node-cron');
        const Order = require('./models/WashOrder');
        const order = { _id: 'example', phone: '01000000000', package: { name: 'wash' },
            populate: async () => {}, save: async () => {} };
        let tick;
        t.mock.method(cron, 'schedule', (_, fn) => { tick = fn; });
        t.mock.method(Order, 'find', () => ({ select: () => ({ limit: () => [order] }) }));
        t.mock.method(Order, 'findOneAndUpdate', async () => order);
        process.env.FRONTEND_URL = 'https://example.invalid';
        let template;
        mock.mock.mockImplementation(async (_, options) => {
            template = JSON.parse(options.body).template;
            return Response.json({ messages: [{ id: 'auto' }] });
        });
        require('./utils/whatsappScheduler')();
        await tick();
        assert.equal(template.name, 'flash_wash_completed_detailsflash_wash_completed_details');
        assert.equal(template.language.code, 'ar');
        assert.equal(template.components[0].parameters.length, 3);
        assert.equal(template.components[0].parameters[2].text, 'https://example.invalid/rating/example');
        assert.equal(order.whatsappNotificationStatus, 'sent');
        await ingest(event({ statuses: [{ id: 'auto', status: 'failed' }] }));
        const auto = await Message.findOne({ metaId: 'auto' });
        assert.equal(auto.phone, chat.phone);
        assert.equal(auto.status, 'failed');
        assert.equal(auto.type, 'template');
    });
});
