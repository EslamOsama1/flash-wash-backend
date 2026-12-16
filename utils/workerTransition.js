const AppError = require('./appError');

// Keep the final order assignment and checkout mutually exclusive in this
// API process. Photo uploads run outside the guard and may outlast a shift.
const busy = new Set();

module.exports = async function workerTransition(workerId, write) {
    const key = String(workerId);
    if (busy.has(key)) {
        throw new AppError('Worker status is changing. Please try again.', 409);
    }
    busy.add(key);
    try {
        return await write();
    } finally {
        busy.delete(key);
    }
};
