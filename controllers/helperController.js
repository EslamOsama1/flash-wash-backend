const Helper = require('../models/Helper');
const WashOrder = require('../models/WashOrder');
const catchAsync = require('../utils/catchAsync');
const appError = require('../utils/appError');

// =========================
// GET ALL HELPERS - MONTHLY POINTS
// =========================
exports.getAllHelpers = catchAsync(async (req, res, next) => {
    const now = new Date();

    // Default: current month and year
    const month = Number(req.query.month ?? now.getMonth() + 1);
    const year = Number(req.query.year ?? now.getFullYear());

    if (
        !Number.isInteger(month) ||
        month < 1 ||
        month > 12 ||
        !Number.isInteger(year) ||
        year < 2000 ||
        year > 9999
    ) {
        return next(new appError('Invalid month or year', 400));
    }

    const startDate = new Date(Date.UTC(year, month - 1, 1));
    const endDate = new Date(Date.UTC(year, month, 1));

    const helpers = await Helper.find().sort({ createdAt: -1 });

    const helpersWithPoints = await Promise.all(
        helpers.map(async (helper) => {
            const points = await WashOrder.countDocuments({
                helper: helper._id,
                status: 'completed',
                completedAt: {
                    $gte: startDate,
                    $lt: endDate,
                },
            });

            return {
                ...helper.toObject(),
                points,
            };
        })
    );

    res.status(200).json({
        status: 'success',
        results: helpersWithPoints.length,
        data: {
            helpers: helpersWithPoints,
            statistics: {
                month,
                year,
            },
        },
    });
});
// =========================
// GET ACTIVE HELPERS
// =========================
exports.getActiveHelpers = catchAsync(async (req, res, next) => {
    const helpers = await Helper.find({ isActive: true })
        .select('name')
        .sort({ name: 1 });

    res.status(200).json({
        status: 'success',
        results: helpers.length,
        data: {
            helpers,
        },
    });
});

// =========================
// CREATE HELPER
// =========================
exports.createHelper = catchAsync(async (req, res, next) => {
    const { name } = req.body;

    if (!name || !name.trim()) {
        return next(new appError('Helper name is required', 400));
    }

    const helper = await Helper.create({
        name: name.trim(),
    });

    res.status(201).json({
        status: 'success',
        data: {
            helper,
        },
    });
});

// =========================
// UPDATE HELPER
// =========================
exports.updateHelper = catchAsync(async (req, res, next) => {
    const { name } = req.body;

    if (!name || !name.trim()) {
        return next(new appError('Helper name is required', 400));
    }

    const helper = await Helper.findByIdAndUpdate(
        req.params.id,
        { name: name.trim() },
        {
            new: true,
            runValidators: true,
        }
    );

    if (!helper) {
        return next(new appError('Helper not found', 404));
    }

    res.status(200).json({
        status: 'success',
        data: {
            helper,
        },
    });
});

// =========================
// ACTIVATE / DEACTIVATE HELPER
// =========================
exports.toggleHelperStatus = catchAsync(async (req, res, next) => {
    const helper = await Helper.findById(req.params.id);

    if (!helper) {
        return next(new appError('Helper not found', 404));
    }

    helper.isActive = !helper.isActive;

    await helper.save();

    res.status(200).json({
        status: 'success',
        data: {
            helper,
        },
    });
});

// =========================
// DELETE HELPER
// =========================
exports.deleteHelper = catchAsync(async (req, res, next) => {
    const helper = await Helper.findById(req.params.id);

    if (!helper) {
        return next(new appError('Helper not found', 404));
    }

    const hasOrders = await WashOrder.exists({
        helper: helper._id,
    });

    if (hasOrders) {
        return next(
            new appError(
                'This helper has orders. Deactivate instead to preserve order history.',
                400
            )
        );
    }

    await Helper.findByIdAndDelete(req.params.id);

    res.status(204).json({
        status: 'success',
        data: null,
    });
});