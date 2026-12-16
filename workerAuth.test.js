const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const express = require('express');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const Worker = require('./models/Worker');
const { normalizePhone } = require('./utils/workerPhone');

test('Egyptian mobile digits, prefixes and separators', () => {
    for (const value of ['01012345678', '+20 10-1234-5678', '00201012345678',
        '201012345678', '٠١٠١٢٣٤٥٦٧٨', '۰۱۰۱۲۳۴۵۶۷۸']) {
        assert.equal(normalizePhone(value), '01012345678');
    }
    for (const value of ['01912345678', '02', {}, null]) assert.equal(normalizePhone(value), null);
});

test('isolated worker routes, legacy accounts, collisions and sessions', async t => {
    process.env.JWT_SECRET = randomUUID();
    process.env.JWT_EXPIRES_IN = '7d';
    process.env.NODE_ENV = 'production';
    const listener = require('node:net').createServer().listen(0, '127.0.0.1');
    await once(listener, 'listening');
    const port = listener.address().port;
    listener.close();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'worker-auth-'));
    const db = spawn(process.env.MONGOD_BINARY || 'C:/Program Files/MongoDB/Server/9.0/bin/mongod.exe',
        ['--dbpath', dir, '--bind_ip', '127.0.0.1', '--port', String(port)],
        { windowsHide: true, stdio: 'ignore' });
    t.after(async () => {
        await mongoose.disconnect();
        if (db.pid && db.exitCode === null) {
            const closed = once(db, 'exit');
            db.kill();
            await closed;
        }
        fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
    });
    await once(db, 'spawn');
    await mongoose.connect('mongodb://127.0.0.1:' + port + '/' + randomUUID());
    await Worker.init();
    const app = express();
    app.use(express.json());
    app.use('/workers', require('./routes/workerRoutes'));
    app.use('/attendance', require('./routes/attendanceRoutes'));
    for (const moduleName of ['./utils/gemini', './utils/cloudinary']) {
        require.cache[require.resolve(moduleName)] = { loaded: true, exports: {} };
    }
    const upload = async () => ({ secure_url: 'https://example.invalid/photo' });
    Object.assign(require('./utils/cloudinary'), { uploadAfterWashImage: upload, uploadBeforeWashImage: upload });
    app.use('/Orders', require('./routes/washOrderRoutes'));
    app.use(require('./controllers/errorController'));
    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => server.close());
    const request = async (url, token, body, method = body ? 'POST' : 'GET') => {
        const response = await fetch('http://127.0.0.1:' + server.address().port + url, {
            method, body: JSON.stringify(body),
            headers: { 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }) },
        });
        const result = await response.json();
        assert.ok(!result.data?.worker?.password);
        return { status: response.status, message: result.message, ...result.data, token: result.token, expiresAt: result.expiresAt };
    };
    const sign = (role, expiresIn = 60) => jwt.sign({ role, id: new mongoose.Types.ObjectId() },
        process.env.JWT_SECRET, { expiresIn });
    const admin = sign('admin');
    const password = randomUUID();
    const phone = '01012345678';
    const login = (number, pass = password) => request('/workers/login', null, { phone: number, password: pass });
    const create = number => request('/workers', admin, { name: 'Test', phone: number, password });
    const created = await create('+201012345678');
    assert.equal(created.status, 201);
    assert.equal(created.worker.phone, phone);
    assert.equal((await create('010 12345678')).status, 409);
    assert.equal((await create('invalid')).status, 400);
    const session = await login('٠١٠١٢٣٤٥٦٧٨');
    assert.equal(session.status, 200);
    assert.ok(session.expiresAt > Date.now() / 1000);
    assert.equal((await login(phone, password + ' ')).status, 401);
    assert.equal((await login(phone, randomUUID())).status, 401);
    assert.equal((await login({})).status, 400);
    for (const token of [undefined, randomUUID(), sign('worker', -1)]) {
        assert.equal((await request('/attendance/me', token)).status, 401);
    }
    assert.equal((await request('/attendance/me', session.token)).status, 200);
    assert.equal((await request('/attendance/me', admin)).status, 403);
    assert.equal((await request('/attendance', session.token)).status, 403);
    assert.equal((await request('/workers', session.token)).status, 403);
    const oldSession = jwt.sign({ role: 'worker', id: created.worker._id },
        process.env.JWT_SECRET, { expiresIn: 60 });
    assert.equal((await request('/attendance/me', oldSession)).status, 200);
    assert.equal((await request('/Orders/waiting', oldSession)).status, 403);
    assert.equal((await request('/Orders/my-active-wash', oldSession)).washOrder, null);
    assert.equal((await request('/Orders/my-active-wash', admin)).status, 403);
    assert.equal((await request('/Orders/my-active-wash', sign('operational_manager'))).status, 403);
    await mongoose.connection.collection('attendances').insertOne({
        worker: new mongoose.Types.ObjectId(created.worker._id), date: new Date(), checkIn: { time: new Date() },
    });
    assert.equal((await request('/Orders/waiting', oldSession)).status, 200);
    assert.equal((await request('/Orders/waiting', admin)).status, 403);
    assert.equal((await request('/Orders/waiting', sign('operational_manager'))).status, 403);
    const worker = new mongoose.Types.ObjectId(created.worker._id);
    const location = { latitude: 30, longitude: 31 };
    await require('./models/BusinessSetting').create({ location });
    const pkg = new mongoose.Types.ObjectId();
    await mongoose.connection.collection('packages').insertOne({ _id: pkg, name: 'Test' });
    const order = {
        worker, status: 'washing', paymentStatus: 'paid', customerName: 'Test', phone,
        car: 'Test', plateNumber: 'Test', package: pkg, packagePrice: 10, packageCost: 1,
        workerCommission: 1, cafeCommission: 1, totalPrice: 10,
    };
    const orders = mongoose.connection.collection('washorders');
    const photos = async (id, action, count = 2) => {
        const body = new FormData();
        for (let i = 0; i < count; i++) body.append('photos', new Blob(['test'], { type: 'image/jpeg' }), 'test.jpg');
        const response = await fetch('http://127.0.0.1:' + server.address().port + '/Orders/' + id + '/' + action,
            { method: 'POST', headers: { Authorization: 'Bearer ' + oldSession }, body });
        return response.status;
    };
    await t.test('checkout refuses any assigned washing order and keeps attendance open', async () => {
        const { insertedId } = await orders.insertOne({ ...order, worker: null, status: 'waiting' });
        assert.equal(await photos(insertedId, 'start'), 200);
        const blocked = await request('/attendance/check-out', oldSession, location);
        assert.equal(blocked.status, 409);
        assert.equal(blocked.message, 'يجب إنهاء عمليات الغسيل الجارية أولاً');
        assert.ok(!(await request('/attendance/me', oldSession)).attendance.checkOut?.time);
        assert.equal(await photos(insertedId, 'finish'), 200);
        await orders.insertOne({ ...order, worker: new mongoose.Types.ObjectId() });
        assert.equal((await request('/attendance/check-out', oldSession, location)).status, 200);
    });
    await t.test('checked-out worker can find and finish only their own existing washes', async () => {
        assert.equal((await request('/Orders/waiting', oldSession)).status, 403);
        assert.equal((await request('/Orders/my-active-wash', oldSession)).washOrder, null);
        const { insertedId } = await orders.insertOne({ ...order });
        const other = await orders.insertOne({ ...order, worker: null });
        const foreign = await orders.findOne({ worker: { $nin: [worker, null] }, status: 'washing' });
        assert.equal(await photos(foreign._id, 'finish'), 403);
        assert.equal(await photos(other.insertedId, 'finish'), 403);
        assert.equal(await photos(insertedId, 'start'), 403);
        assert.equal((await request('/Orders/my-active-wash', oldSession)).washOrder._id, String(insertedId));
        assert.equal(await photos(insertedId, 'finish', 1), 400);
        assert.equal(await photos(insertedId, 'finish'), 200);
        assert.equal(await photos(insertedId, 'finish'), 409);
        assert.equal((await orders.findOne({ _id: insertedId })).whatsappNotificationStatus, 'pending');
        assert.equal((await request('/Orders/my-active-wash', oldSession)).washOrder, null);
        assert.ok((await request('/attendance/me', oldSession)).attendance.checkOut.time);
    });
    const legacy = await Worker.create({ name: 'Legacy', phone: '+20 11 12345678', password });
    assert.equal((await login('01112345678')).status, 200);
    const patch = body => request('/workers/' + created.worker._id, admin, body, 'PATCH');
    assert.equal((await patch({ phone: '01112345678' })).status, 409);
    assert.equal((await patch({ name: 'Updated' })).status, 200);
    assert.equal((await login(phone)).status, 200);
    assert.equal((await patch({ isActive: false })).status, 200);
    assert.equal((await login(phone)).status, 403);
    assert.equal((await request('/attendance/me', session.token)).status, 401);
    assert.equal((await request('/Orders/waiting', oldSession)).status, 401);
    assert.equal((await request('/Orders/my-active-wash', oldSession)).status, 401);
    assert.equal((await patch({ isActive: true })).status, 200);
    assert.equal((await request('/attendance/me', session.token)).status, 401);
    const reactivated = await login(phone);
    assert.equal((await request('/attendance/me', reactivated.token)).status, 200);
    const nextPassword = randomUUID();
    assert.equal((await patch({ password: nextPassword })).status, 200);
    assert.equal((await request('/attendance/me', reactivated.token)).status, 401);
    const fresh = await login(phone, nextPassword);
    assert.equal((await request('/attendance/me', fresh.token)).status, 200);
    await Worker.create({ name: 'Other', phone: '01112345678', password });
    assert.equal((await login(legacy.phone)).status, 409);
    assert.equal((await Worker.findById(legacy.id)).phone, legacy.phone);
    await Worker.create({ name: 'Old', phone: 'legacy-id', password });
    assert.equal((await login('legacy-id')).status, 200);
});
