const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const paths = require('node:path');
const { spawn } = require('node:child_process');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const express = require('express');
const router = require('./routes/expenseRoutes');
const Expense = require('./models/Expense');
const monthly = require('./utils/monthlyExpenses');

test('Cairo calendar', () => {
    assert.equal(monthly.today(new Date('2025-06-01T21:00Z')), '2025-06-02');
    assert.equal(monthly.today(new Date('2025-01-01T21:59Z')), '2025-01-01');
    assert.equal(monthly.scheduled('2024-01-31', 31, 1), '2024-02-29');
    assert.equal(monthly.scheduled('2025-01-31', 31, 1), '2025-02-28');
    assert.equal(monthly.scheduled('2025-02-28', 31, 1), '2025-03-31');
});

test('isolated monthly expenses', { timeout: 90000 }, async t => {
    const dir = fs.mkdtempSync(paths.join(os.tmpdir(), 'wash-monthly-'));
    const listener = require('node:net').createServer();
    await new Promise(resolve => listener.listen(0, '127.0.0.1', resolve));
    const port = listener.address().port;
    listener.close();
    const host = '127.0.0.1:' + port;
    const db = spawn(process.env.MONGOD_BINARY || 'C:/Program Files/MongoDB/Server/9.0/bin/mongod.exe',
        ['--dbpath', dir, '--bind_ip', '127.0.0.1', '--port', String(port), '--replSet', 'inbox'],
        { windowsHide: true, stdio: 'ignore' });
    const app = express();
    app.get('/stats', require('./controllers/financialController').getFinancialStats);
    app.use(express.json());
    app.use(router);
    app.use((err, req, res, next) => res.status(err.statusCode || 500).send(err.message));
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
    process.env.JWT_SECRET = crypto.randomUUID();
    const api = async (method, path, body, status, role = 'admin') => {
        const response = await fetch('http://127.0.0.1:' + server.address().port + path, {
            method, body: JSON.stringify(body),
            headers: { 'Content-Type': 'application/json',
                Authorization: 'Bearer ' + jwt.sign({ role }, process.env.JWT_SECRET) },
        });
        const result = await response.text();
        assert.equal(response.status, status, result);
        if (result && status < 400) return JSON.parse(result).data;
    };
    const date = monthly.today();
    const source = { date: monthly.scheduled(date, 1, -3), title: 'Rent', category: 'rent', amount: 10 };
    const recurrence = { day: 1, first: monthly.scheduled(date, 1, -2) };
    const { expense } = await api('POST', '/', source, 201);
    const path = '/' + expense._id;
    await api('PATCH', path, { amount: 20 }, 200);
    const route = path + '/monthly';
    await api('POST', route, recurrence, 403, 'worker');
    await api('POST', route, recurrence, 201);
    await api('POST', route, recurrence, 409);
    assert.equal((await api('GET', '/stats', undefined, 200)).totalExpenses, 20);
    await mongoose.disconnect();
    await mongoose.connect(uri + '?replicaSet=inbox');
    await Promise.all([1, 2].map(() => monthly.processRule(expense._id)));
    assert.equal(await Expense.countDocuments(), 4);
    await api('PATCH', route, { ...source, description: '', amount: 50, day: 5 }, 200);
    await api('PATCH', route, { paused: true }, 200);
    await monthly.Rule.updateOne({}, { next: monthly.scheduled(date, 5, -2) });
    await monthly.processRule(expense._id);
    await api('PATCH', route, { paused: false }, 200);
    assert.ok((await monthly.Rule.findOne()).next > date);
    assert.equal((await api('GET', '/stats', undefined, 200)).totalExpenses, 80);
    const generated = await Expense.findOne({ occurrence: { $exists: true } });
    await api('DELETE', '/' + generated.id, undefined, 204);
    await monthly.processRule(expense._id);
    await api('DELETE', path, undefined, 204);
    assert.equal(await Expense.countDocuments(), 2);
    await api('POST', '/', { ...source, recurrence: { day: 32 } }, 400);
    const { expense: active } = await api('POST', '/', { ...source, recurrence }, 201);
    assert.equal(await Expense.countDocuments(), 3);
    assert.equal(await monthly.Rule.countDocuments(), 2);
    assert.equal((await monthly.Rule.findById(expense._id)).paused, false);

    // Stop from a generated record even after the original has been deleted.
    const child = await Expense.findOne({ occurrence: { $exists: true } });
    const childPath = '/' + child.id + '?stopRule=';
    await api('DELETE', childPath + active._id, undefined, 400);
    assert.ok(await Expense.exists({ _id: child.id }));
    await api('DELETE', childPath + expense._id, undefined, 403, 'worker');
    await api('PATCH', route, { paused: true }, 200);
    await api('DELETE', childPath + expense._id, undefined, 204);
    await api('PATCH', route, { paused: false }, 404);
    assert.ok((await monthly.Rule.findById(expense._id)).cancelledAt);
    const afterStop = await api('GET', '/', undefined, 200);
    assert.deepEqual(afterStop.rules.map(rule => rule._id), [active._id]);
    assert.equal(afterStop.expenses.length, 2);
    assert.equal((await api('GET', '/stats', undefined, 200)).totalExpenses, 30);

    // Replaying the deleted month must not restore the expense.
    await monthly.processRule(active._id);
    const latestKey = active._id + '/' + date.slice(0, 7);
    const latest = await Expense.findOne({ occurrence: latestKey });
    await api('DELETE', '/' + latest.id, undefined, 204);
    await monthly.Rule.updateOne({ _id: active._id }, { next: monthly.scheduled(date, 1) });
    await monthly.processRule(active._id);
    assert.equal(await Expense.countDocuments({ occurrence: latestKey }), 0);

    // Race cancellation of an original with workers holding stale due IDs.
    await monthly.Rule.updateOne({ _id: active._id }, { next: monthly.scheduled(date, 1) });
    const history = await Expense.find({ occurrence: { $exists: true } }).sort('_id').lean();
    await Promise.all([
        api('DELETE', '/' + active._id + '?stopRule=' + active._id, undefined, 204),
        monthly.processRule(active._id),
        monthly.processRule(active._id),
    ]);
    await monthly.processRule(active._id);
    assert.deepEqual(await Expense.find().sort('_id').lean(), history);
    assert.deepEqual((await api('GET', '/', undefined, 200)).rules, []);
    // Force a worker to read a genuinely due rule before cancellation commits.
    const { expense: due } = await api('POST', '/', { ...source, recurrence }, 201);
    const read = Promise.withResolvers();
    const release = Promise.withResolvers();
    const save = monthly.Rule.prototype.save;
    const gate = t.mock.method(monthly.Rule.prototype, 'save', async function (...args) {
        read.resolve();
        await release.promise;
        return save.apply(this, args);
    });
    const worker = monthly.processRule(due._id);
    try {
        await Promise.race([read.promise, worker]);
        await api('DELETE', '/' + due._id + '?stopRule=' + due._id, undefined, 204);
    } finally {
        gate.mock.restore();
        release.resolve();
        await worker;
    }
    assert.deepEqual(await Expense.find().sort('_id').lean(), history);

    const { expense: ordinary } = await api('POST', '/', source, 201);
    await api('DELETE', '/' + ordinary._id + '?stopRule=' + ordinary._id, undefined, 409);
    await api('DELETE', '/' + ordinary._id, undefined, 204);
});
