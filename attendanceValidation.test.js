const test = require('node:test');
const assert = require('node:assert/strict');
const Attendance = require('./models/Attendance');
const WashOrder = require('./models/WashOrder');
const Settings = require('./models/BusinessSetting');
const { checkIn, checkOut } = require('./controllers/attendanceController');

const location = { latitude: 30, longitude: 31 };

function checkout(t, body, activeAt) {
    const steps = [];
    let checks = 0;
    t.mock.method(Attendance, 'findOne', async () => ({
        checkIn: { time: new Date() },
        save: async () => steps.push('save'),
    }));
    t.mock.method(WashOrder, 'exists', async filter => {
        assert.deepEqual(filter, { worker: 'worker', status: 'washing' });
        steps.push('wash');
        return ++checks === activeAt;
    });
    t.mock.method(Settings, 'findOne', async () => {
        steps.push('location');
        return { location, attendanceRadius: 100 };
    });
    return new Promise(resolve => checkOut({ body, user: { id: 'worker' } }, {
        status: status => ({ json: () => resolve({ status, steps }) }),
    }, err => resolve({ status: err.statusCode, message: err.message, steps })));
}

for (const body of [{}, { latitude: 31, longitude: 31 }]) {
    test('active wash precedes location validation: ' + JSON.stringify(body), async t => {
        const result = await checkout(t, body, 1);
        assert.equal(result.status, 409);
        assert.equal(result.message, 'يجب إنهاء عمليات الغسيل الجارية أولاً');
        assert.deepEqual(result.steps, ['wash']);
    });
}

test('a wash assigned after the initial check blocks the final save', async t => {
    const result = await checkout(t, location, 2);
    assert.equal(result.status, 409);
    assert.deepEqual(result.steps, ['wash', 'wash']);
});

test('checkout ignores missing and out-of-range coordinates without skipping wash checks', async t => {
    const result = await checkout(t, { latitude: 500, longitude: 500 });
    assert.equal(result.status, 200);
    assert.deepEqual(result.steps, ['wash', 'wash', 'save']);
});

test('check-in and checkout record only timestamps without location', async t => {
    t.mock.method(Settings, 'findOne', async () => ({
        openingTime: '00:00', closingTime: '00:00', weeklyDaysOff: [],
    }));
    let record = null;
    t.mock.method(Attendance, 'findOne', async () => record);
    t.mock.method(Attendance, 'create', async data => (record = { ...data, save: async () => {} }));
    t.mock.method(WashOrder, 'exists', async () => false);
    const call = handler => new Promise((resolve, reject) => handler({ user: { id: 'worker' } }, {
        status: status => ({ json: () => resolve(status) }),
    }, reject));
    assert.equal(await call(checkIn), 201);
    assert.deepEqual(Object.keys(record.checkIn), ['time']);
    assert.equal(await call(checkOut), 200);
    assert.deepEqual(Object.keys(record.checkOut), ['time']);
});
