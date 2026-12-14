const test = require('node:test');
const assert = require('node:assert/strict');
const Order = require('./models/WashOrder');
const { getDashboard } = require('./controllers/operationalManagerController');

function dashboard(query) {
    return new Promise((resolve, reject) => {
        getDashboard({ query }, {
            status() { return this; },
            json(result) { resolve(result.data); },
        }, reject);
    });
}

test('count-only dashboard matches every pending flagged order, without loading any order details', async t => {
    const rows = [
        ...Array.from({ length: 123 }, () => ({ status: 'pending', needsAttention: true })),
        { status: 'pending', needsAttention: false }, { status: 'pending' },
        ...['cancelled', 'washing', 'completed', 'waiting'].map(status => ({ status, needsAttention: true })),
    ];
    const find = t.mock.method(Order, 'find', async () => rows);
    t.mock.method(Order, 'countDocuments', async filter => rows.filter(
        row => Object.entries(filter).every(([key, value]) => row[key] === value)
    ).length);
    const count = await dashboard({ attentionOnly: '1', page: '2', limit: '5' });
    assert.deepEqual(count, { stats: { needsAttention: 123 } });
    assert.equal(find.mock.callCount(), 0);
    const full = await dashboard({});
    assert.equal(count.stats.needsAttention, full.needsAttentionOrders.length);
    assert.equal(count.stats.needsAttention, full.stats.needsAttention);
    rows.splice(0, 123);
    assert.equal((await dashboard({ attentionOnly: '1' })).stats.needsAttention, 0);
});
