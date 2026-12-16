const Worker = require('../models/Worker');
const catchAsync = require('../utils/catchAsync');
const AppError = require('../utils/appError');

module.exports = catchAsync(async (req, res, next) => {
    if (req.user.role !== 'worker') {
        return next(new AppError('Worker access required', 403));
    }
    const worker = await Worker.findById(req.user.id).select('isActive +sessionVersion');
    if (!worker?.isActive || (worker.sessionVersion ?? 0) !== req.user.sessionVersion) {
        return next(new AppError('Worker session no longer valid', 401));
    }
    next();
});
