const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const Order = require('./models/WashOrder');
const Package = require('./models/Package');
const Settings = require('./models/BusinessSetting');
const { checkoutIdentity, indexOptions } = require('./utils/checkout');

// Load the real controller without initializing external service clients or dotenv.
for (const name of ['./utils/gemini', './utils/cloudinary']) {
    require.cache[require.resolve(name)] = { loaded: true, exports: {} };
}
const { createWashOrder, submitPayment } = require('./controllers/washOrderController');
const base = 'a'.repeat(24);
const addon = 'b'.repeat(24);
const draft = {
    customerName: 'Test', phone: '123', car: 'Car', plateNumber: 'ABC',
    package: base, addOns: [addon],
    checkoutKey: '1'.repeat(64), checkoutSecret: '2'.repeat(64), expectedTotal: 120,
};

function request(body, action = createWashOrder) {
    return new Promise((resolve, reject) => {
        action({ body, params: { id: 'test' } }, {
            set() { return this; },
            status(code) { this.code = code; return this; },
            json(data) { resolve({ http: this.code, ...JSON.parse(JSON.stringify(data)) }); },
        }, reject);
    });
}

function fixture(t) {
    const rows = [];
    const mock = (obj, name, fn) => t.mock.method(obj, name, fn);
    mock(Package, 'findOne', async () => ({ _id: base, price: 100 }));
    mock(Package, 'find', async () => [{ _id: addon, price: 20, name: 'Extra' }]);
    mock(Settings, 'findOne', async () => ({ openingTime: '00:00', closingTime: '99:99' }));
    mock(Order.collection, 'createIndex', async (key, options) => {
        assert.deepEqual(key, { checkoutHash: 1 });
        assert.equal(options.unique, true);
    });
    mock(Order.collection, 'findOne', async query => rows.find(row => row.checkoutHash === query.checkoutHash));
    mock(Order, 'findById', async id => rows.find(row => row._id === id));
    mock(Order, 'create', async data => {
        // Simulate MongoDB's unique-index collision even when all pre-reads missed.
        if (data.checkoutHash && rows.some(row => row.checkoutHash === data.checkoutHash)) {
            throw Object.assign(new Error('duplicate'), { code: 11000 });
        }
        const order = new Order(data);
        rows.push(order);
        return order;
    });
    return rows;
}

test('simultaneous submissions, lost response and later retry share one order and token', async t => {
    const rows = fixture(t);
    const replies = await Promise.all(Array.from({ length: 8 }, () => request(draft)));
    assert.equal(rows.length, 1);
    assert.equal(replies.filter(r => r.http === 201).length, 1);
    assert.equal(Order.create.mock.callCount(), 8);
    rows[0].status = 'waiting';
    rows[0].paymentStatus = 'paid';
    const retry = await request(draft);
    assert.equal(retry.data.newOrder.status, 'waiting');
    for (const response of replies) {
        assert.equal(response.data.newOrder._id, retry.data.newOrder._id);
        assert.equal(response.data.cancellationToken, retry.data.cancellationToken);
        for (const key of ['checkoutHash', 'checkoutProof', 'cancellationTokenHash', 'checkoutSecret']) {
            assert.equal(key in response.data.newOrder, false);
        }
    }
    assert.equal(createHash('sha256').update(retry.data.cancellationToken).digest('hex'),
        rows[0].cancellationTokenHash);
});

test('key alone, incorrect secret and altered checkout cannot retrieve the order', async t => {
    const rows = fixture(t);
    await request(draft);
    assert.throws(() => checkoutIdentity({ checkoutKey: draft.checkoutKey }), { statusCode: 400 });
    for (const change of [{ checkoutSecret: '3'.repeat(64) }, { phone: '456' },
        { addOns: [] }, { helper: 'different' }, { expectedTotal: 100 }]) {
        await assert.rejects(request({ ...draft, ...change }), { statusCode: 409 });
    }
    assert.equal(rows.length, 1);
});

test('changed price stops before insertion and returns current add-on prices', async t => {
    const rows = fixture(t);
    const reply = await request({ ...draft, expectedTotal: 119 });
    assert.equal(reply.http, 409);
    assert.equal(reply.code, 'PRICE_CHANGED');
    assert.equal(reply.totalPrice, 120);
    assert.equal(reply.addOns[0].price, 20);
    assert.equal(rows.length, 0);
});

test('legacy creation remains unkeyed and partial index excludes old orders', async t => {
    const rows = fixture(t);
    const { checkoutKey, checkoutSecret, expectedTotal, ...legacy } = draft;
    await request(legacy);
    await request(legacy);
    assert.equal(rows.length, 2);
    assert.equal(rows[0].checkoutHash, undefined);
    assert.deepEqual(indexOptions.partialFilterExpression, { checkoutHash: { $type: 'string' } });
    assert.ok(Order.schema.indexes().some(([key, options]) => key.checkoutHash && options.unique));
    assert.ok(Order.schema.indexes().some(([key, options]) => key.paymentReference && options.unique));
});

test('existing paid or review orders ignore a second payment', async t => {
    for (const order of [{ paymentStatus: 'paid', status: 'waiting' },
        { status: 'pending', paymentStatus: 'pending', needsAttention: true }]) {
        const mock = t.mock.method(Order, 'findById', async () => order);
        assert.deepEqual((await request({ paymentMethod: 'cash' }, submitPayment)).data.washOrder, order);
        mock.mock.restore();
    }
});

test('legacy pending cash submission still requires manager review', async t => {
    const order = new Order({ status: 'pending', paymentStatus: 'pending' });
    t.mock.method(Order, 'findById', async () => order);
    t.mock.method(order, 'savePendingOrder', async conditions => {
        assert.deepEqual(conditions, { needsAttention: { $ne: true } });
        return order;
    });
    const result = await request({ paymentMethod: 'cash' }, submitPayment);
    assert.equal(result.data.washOrder.needsAttention, true);
    assert.equal(result.data.washOrder.cashApprovalStatus, 'pending');
    assert.equal(result.data.washOrder.paymentStatus, 'pending');
});
