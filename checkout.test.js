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
        action({ body, query: body, params: { id: 'test' } }, {
            set() { return this; },
            status(code) { this.code = code; return this; },
            json(data) { resolve({ http: this.code, ...JSON.parse(JSON.stringify(data)) }); },
        }, reject);
    });
}

function fixture(t, pkg = {}, settings = {}, extras = [{ _id: addon, price: 20, name: 'Extra' }]) {
    const rows = [];
    const mock = (obj, name, fn) => t.mock.method(obj, name, fn);
    mock(Package, 'findOne', async () => ({ _id: base, price: 100, ...pkg }));
    mock(Package, 'find', async () => extras);
    mock(Settings, 'findOne', async () => ({ openingTime: '00:00', closingTime: '99:99', ...settings }));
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

const commissions = (workerCommission, cafeCommission) => ({ workerCommission, cafeCommission });
for (const [label, settings, pkg, expected] of [
    ['general only', commissions(5, 3), commissions(0, 0), [5, 3]],
    ['package only', commissions(0, 0), commissions(4, 2), [4, 2]],
    ['combined', commissions(0.1, 3), commissions(0.2, 2), [0.3, 5]],
    ['zero', commissions(0, 0), commissions(0, 0), [0, 0]],
    ['legacy', commissions(5, 3), {}, [5, 3]],
]) {
    test('checkout commissions: ' + label, async t => {
        const rows = fixture(t, pkg, settings);
        await request({ ...draft, ...commissions(999, 999) });
        assert.deepEqual([rows[0].workerCommission, rows[0].cafeCommission], expected);
    });
}

test('package defaults, input validation and edits', async t => {
    const { createPackage, updatePackage } = require('./controllers/packageController');
    const pkg = Package.hydrate({ type: 'base' });
    assert.equal(pkg.workerCommission, 0);
    assert.equal(pkg.cafeCommission, 0);
    t.mock.method(Package, 'findByIdAndUpdate', async (_, update) => pkg.set(update.$set));
    t.mock.method(Package, 'create', async body => new Package(body));
    const created = await request({ type: 'add_on', ...commissions('1.25', '0.50') }, createPackage);
    assert.equal(created.data.package.workerCommission, 1.25);
    assert.equal(created.data.package.cafeCommission, 0.5);
    await request({ type: 'add_on', ...commissions('2.50', 3) }, updatePackage);
    assert.equal(pkg.workerCommission, 2.5);
    assert.equal(pkg.cafeCommission, 3);
    for (const action of [createPackage, updatePackage]) {
        for (const value of [0.001, -1, '-2', 'abc', null, '', false, [], Infinity, NaN]) {
            for (const field of ['workerCommission', 'cafeCommission']) {
                await assert.rejects(request({ [field]: value }, action), { statusCode: 400 });
            }
        }
    }
});

test('duplicate add-ons still fail checkout', async t => {
    const rows = fixture(t);
    await assert.rejects(request({ ...draft, addOns: [addon, addon] }), { statusCode: 400 });
    assert.equal(rows.length, 0);
});

test('add-on commissions alone are charged once', async t => {
    const rows = fixture(t, {}, commissions(0, 0), [
        { _id: addon, price: 20, name: 'Extra', ...commissions(2, 3) },
    ]);
    await request(draft);
    assert.equal(rows[0].workerCommission, 2);
    assert.equal(rows[0].cafeCommission, 3);
});

test('reports use original commissions after rates change', async t => {
    const pkg = { cost: 10, ...commissions(4, 2) };
    const settings = commissions(5, 3);
    const extras = [
        { _id: addon, price: 20, cost: 4, name: 'Extra', ...commissions(1.25, 2.5) },
        { _id: 'c'.repeat(24), price: 30, cost: 6, name: 'Wax', ...commissions(3.75, 1.5) },
    ];
    const body = { ...draft, expectedTotal: 150, addOns: extras.map(item => item._id) };
    const rows = fixture(t, pkg, settings, extras);
    await request(body);
    Object.assign(extras[0], commissions(100, 100));
    Object.assign(pkg, commissions(50, 50));
    Object.assign(settings, commissions(60, 60));
    await request(body);
    assert.equal(rows.length, 1);
    const orders = [{ ...rows[0].toObject(), package: { name: 'Base' }, worker: 'w',
        status: 'completed', paidAt: new Date('2026-01-15'), completedAt: new Date('2026-01-15') }];
    const query = data => ({
        populate() { return this; }, sort: () => data,
        select() { return this; }, lean: () => data,
    });
    t.mock.method(Order, 'find', () => query(orders));
    t.mock.method(Order, 'countDocuments', async () => 0);
    t.mock.method(require('./models/Expense'), 'find', () => query([]));
    const { data } = await request({}, require('./controllers/financialController').getFinancialStats);
    assert.equal(data.totalWorkerCommissions, 14);
    assert.equal(data.totalCafeCommissions, 9);
    assert.equal(data.totalOrderCosts, 43);
    assert.equal(data.netProfit, 107);
    assert.equal(data.revenueByPackage[0].profit, 76);
    t.mock.method(require('./models/Worker'), 'find', () => ({ select: () => [{ _id: 'w' }] }));
    t.mock.method(require('./models/Attendance'), 'find', () => query([]));
    const result = await request({ month: '2026-01' },
        require('./controllers/attendanceController').getAdminMonthlyAttendance);
    assert.equal(result.data.monthlySummary[0].workerCommission, 14);
    assert.deepEqual(data.revenueByAddOn.map(item => [item.addOnName, item.cost, item.profit]), [
        ['Extra', 7.75, 12.25], ['Wax', 11.25, 18.75],
    ]);

    // Older orders only recorded general and base commissions at order level.
    Object.assign(orders[0], commissions(9, 5));
    orders[0].addOnSnapshots = extras.map(({ name, price, cost }) => ({ name, price, cost }));
    const legacy = await request({}, require('./controllers/financialController').getFinancialStats);
    assert.equal(legacy.data.revenueByPackage[0].profit, 76);
    assert.deepEqual(legacy.data.revenueByAddOn.map(item => item.profit), [16, 24]);
    assert.equal(legacy.data.netProfit, 116);
});
