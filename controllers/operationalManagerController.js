const WashOrder = require('../models/WashOrder');
const catchAsync = require('../utils/catchAsync');
const appError = require('../utils/appError');


exports.getDashboard = catchAsync(async (req, res, next) => {
    const washOrders = await WashOrder.find();

    const needsAttentionOrders = washOrders.filter(
        order => order.needsAttention === true
    );

    const pendingOrders = washOrders.filter(
        order => order.status === 'pending'
    );
    const waitingOrders = washOrders.filter(
        order =>
            order.status === 'waiting' &&
            order.paymentStatus === 'paid'
    );

    const washingOrders = washOrders.filter(
        order => order.status === 'washing'
    );

    const completedOrders = washOrders.filter(
        order => order.status === 'completed'
    );

    const lateOrders = washingOrders.filter(order => {
        if (!order.startedAt) return false;

        const duration =
            Date.now() - new Date(order.startedAt).getTime();

        return duration >= 45 * 60 * 1000;
    });

    res.status(200).json({
        status: 'success',
        data: {
            stats: {
                pending: pendingOrders.length,
                needsAttention: needsAttentionOrders.length,
                waiting: waitingOrders.length,
                washing: washingOrders.length,
                completed: completedOrders.length,
                late: lateOrders.length,
            },
            pendingOrders,
            needsAttentionOrders,
            waitingOrders,
            washingOrders,
        },
    });
});

exports.confirmPayment = catchAsync(async (req, res, next) => {
    const washOrder = await WashOrder.findById(req.params.id);

    if (!washOrder) {
        return next(new appError('Wash order not found', 404));
    }

    if (
        washOrder.status !== 'pending' ||
        !washOrder.needsAttention
    ) {
        return next(
            new appError(
                'This order is not eligible for manual payment confirmation',
                400
            )
        );
    }

    if (washOrder.paymentMethod === 'cash') {
        washOrder.cashApprovalStatus = 'approved';
    }
    washOrder.needsAttention = false;
    washOrder.attentionReason = undefined;
    washOrder.paymentStatus = 'paid';
    washOrder.paidAt = new Date();

    washOrder.status = 'waiting';

    await washOrder.save();

    res.status(200).json({
        status: 'success',
        message: 'Payment confirmed successfully',
        data: {
            washOrder,
        },
    });
});

exports.cancelOrder = catchAsync(async (req, res, next) => {
    const washOrder = await WashOrder.findById(req.params.id);

    if (!washOrder) {
        return next(new appError('Wash order not found', 404));
    }

    if (!washOrder.needsAttention) {
        return next(
            new appError(
                'This order does not require manual action',
                400
            )
        );
    }

    if (washOrder.paymentMethod === 'cash') {
        washOrder.cashApprovalStatus = 'rejected';
    }
    washOrder.needsAttention = false;
    washOrder.status = 'cancelled';
    washOrder.attentionReason = undefined;

    await washOrder.save();

    res.status(200).json({
        status: 'success',
        message: 'Wash order cancelled successfully',
        data: {
            washOrder,
        },
    });
});



exports.removePendingOrder = catchAsync(async (req, res, next) => {
    const washOrder = await WashOrder.findById(req.params.id);

    if (!washOrder) {
        return next(new appError('Wash order not found', 404));
    }

    if (washOrder.status !== 'pending') {
        return next(
            new appError(
                'Only pending orders can be removed',
                400
            )
        );
    }

    washOrder.status = 'cancelled';
    washOrder.attentionReason = undefined;
    washOrder.needsAttention = false;

    await washOrder.save();

    res.status(200).json({
        status: 'success',
        message: 'Pending order removed successfully',
        data: {
            washOrder,
        },
    });
});