const WashOrder = require('../models/WashOrder');
const catchAsync = require('../utils/catchAsync');
const appError = require('../utils/appError');


const attentionFilter = { status: 'pending', needsAttention: true };

exports.getDashboard = catchAsync(async (req, res, next) => {
    if (req.query.attentionOnly === '1') {
        const needsAttention = await WashOrder.countDocuments(attentionFilter);
        return res.status(200).json({ status: 'success', data: { stats: { needsAttention } } });
    }

    const [washOrders, completedCount] = await Promise.all([
        WashOrder.find({ status: { $in: ['pending', 'waiting', 'washing'] } }),
        WashOrder.countDocuments({ status: 'completed' }),
    ]);

    const needsAttentionOrders = washOrders.filter(
        order => order.status === attentionFilter.status && order.needsAttention === attentionFilter.needsAttention
    );

    const pendingOrders = washOrders.filter(
        order => order.status === 'pending'
    );
    const waitingOrders = washOrders.filter(
        order =>
            order.status === 'waiting' &&
            order.paymentStatus === 'paid' &&
            !order.cancellationRequestedAt
    );
    const cancellationRequests = washOrders.filter(
        order => order.status === 'waiting' && order.cancellationRequestedAt
    );

    const washingOrders = washOrders.filter(
        order => order.status === 'washing'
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
                completed: completedCount,
                late: lateOrders.length,
            },
            pendingOrders,
            needsAttentionOrders,
            waitingOrders,
            cancellationRequests,
            washingOrders,
        },
    });
});

exports.approveCancellation = catchAsync(async (req, res, next) => {
    const { matchedCount } = await WashOrder.updateOne(
        {
            _id: req.params.id,
            status: 'waiting',
            cancellationRequestedAt: { $type: 'date' },
        },
        {
            $set: {
                status: 'cancelled',
                cancellationApprovedAt: new Date(),
                cancellationApprovedBy: req.user.id,
            },
        }
    );

    if (!matchedCount && !(await WashOrder.exists({
        _id: req.params.id,
        status: 'cancelled',
        cancellationApprovedAt: { $type: 'date' },
    }))) {
        return next(new appError('الطلب مفيهوش طلب إلغاء في الانتظار.', 409));
    }

    res.status(200).json({ status: 'success' });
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

    await washOrder.recordPayment({ needsAttention: true });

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

    if (washOrder.status !== 'pending' || !washOrder.needsAttention) {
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

    await washOrder.savePendingOrder();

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

    await washOrder.savePendingOrder();

    res.status(200).json({
        status: 'success',
        message: 'Pending order removed successfully',
        data: {
            washOrder,
        },
    });
});
