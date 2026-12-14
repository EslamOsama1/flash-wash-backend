const { createHash, createHmac } = require('node:crypto');
const AppError = require('./appError');

const digest = value => createHash('sha256').update(value).digest('hex');
const indexOptions = {
    name: 'unique_checkout',
    unique: true,
    partialFilterExpression: { checkoutHash: { $type: 'string' } },
};

function checkoutIdentity(body) {
    const { checkoutKey, checkoutSecret, expectedTotal, customerName, phone,
        car, plateNumber, helper, package: base, addOns = [] } = body;
    if (checkoutKey === undefined && checkoutSecret === undefined && expectedTotal === undefined) return null;
    if (![checkoutKey, checkoutSecret].every(value =>
        typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)) ||
        checkoutKey === checkoutSecret || !Number.isFinite(expectedTotal) || !Array.isArray(addOns)) {
        throw new AppError('Invalid checkout credentials', 400);
    }
    const payload = JSON.stringify([customerName, phone, car, plateNumber, helper || null,
        base, [...addOns].sort(), expectedTotal]);
    const sign = purpose => createHmac('sha256', checkoutSecret)
        .update(JSON.stringify([purpose, checkoutKey, payload])).digest('hex');
    return { checkoutHash: digest(checkoutKey), checkoutProof: sign('proof'),
        cancellationToken: sign('cancel') };
}

// Fail closed until the partial unique index exists, even with autoIndex disabled.
let ready;
async function replayOrder(Model, identity) {
    ready ??= Model.collection.createIndex({ checkoutHash: 1 }, indexOptions)
        .catch(error => { ready = undefined; throw error; });
    await ready;
    const match = await Model.collection.findOne({ checkoutHash: identity.checkoutHash },
        { projection: { checkoutProof: 1 } });
    if (!match) return null;
    if (match.checkoutProof !== identity.checkoutProof) {
        throw new AppError('Checkout conflict', 409);
    }
    return Model.findById(match._id);
}

module.exports = { checkoutIdentity, replayOrder, indexOptions };
