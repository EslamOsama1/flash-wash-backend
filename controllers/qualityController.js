const WashOrder = require('../models/WashOrder');
const catchAsync = require('../utils/catchAsync');

exports.getQualityStats = catchAsync(async (req, res, next) => {
    const { period = 'all', from, to } = req.query;

    const now = new Date();

    let startDate = null;
    let endDate = null;

    // =========================
    // PERIOD
    // =========================

    if (period === 'today') {
        startDate = new Date(now);
        startDate.setHours(0, 0, 0, 0);

        endDate = new Date(now);
        endDate.setHours(23, 59, 59, 999);
    }

    if (period === 'week') {
        startDate = new Date(now);

        startDate.setDate(
            startDate.getDate() - startDate.getDay()
        );

        startDate.setHours(0, 0, 0, 0);

        endDate = new Date(now);
        endDate.setHours(23, 59, 59, 999);
    }

    if (period === 'month') {
        startDate = new Date(
            now.getFullYear(),
            now.getMonth(),
            1
        );

        endDate = new Date(
            now.getFullYear(),
            now.getMonth() + 1,
            0,
            23,
            59,
            59,
            999
        );
    }

    if (period === 'year') {
        startDate = new Date(
            now.getFullYear(),
            0,
            1
        );

        endDate = new Date(
            now.getFullYear(),
            11,
            31,
            23,
            59,
            59,
            999
        );
    }

    if (period === 'custom') {
        if (!from || !to) {
            return res.status(400).json({
                status: 'fail',
                message:
                    'Both from and to dates are required for custom period',
            });
        }

        startDate = new Date(`${from}T00:00:00`);

        endDate = new Date(`${to}T23:59:59.999`);
    }

    // =========================
    // QUERY
    // =========================

    const query = {
        rating: {
            $exists: true,
            $ne: null,
        },
    };

    if (startDate && endDate) {
        query.ratedAt = {
            $gte: startDate,
            $lte: endDate,
        };
    }

    const ratedOrders = await WashOrder.find(query)
        .populate('worker', 'name phone')
        .sort({ ratedAt: -1 });

    // =========================
    // BASIC STATS
    // =========================

    const ratedOrdersCount = ratedOrders.length;

    const totalRating = ratedOrders.reduce(
        (total, order) =>
            total + (Number(order.rating) || 0),
        0
    );

    const averageRating =
        ratedOrdersCount > 0
            ? totalRating / ratedOrdersCount
            : 0;

    // CSI Score
    const csiScore = averageRating;

    // =========================
    // RATING DISTRIBUTION
    // =========================

    const ratingDistribution = {
        5: 0,
        4: 0,
        3: 0,
        2: 0,
        1: 0,
    };

    ratedOrders.forEach((order) => {
        const rating = Number(order.rating);

        if (rating >= 1 && rating <= 5) {
            ratingDistribution[rating] += 1;
        }
    });

    const formattedRatingDistribution = [
        {
            rating: 5,
            count: ratingDistribution[5],
        },
        {
            rating: 4,
            count: ratingDistribution[4],
        },
        {
            rating: 3,
            count: ratingDistribution[3],
        },
        {
            rating: 2,
            count: ratingDistribution[2],
        },
        {
            rating: 1,
            count: ratingDistribution[1],
        },
    ];

    // =========================
    // SENTIMENT
    // =========================

    let positive = 0;
    let neutral = 0;
    let negative = 0;

    ratedOrders.forEach((order) => {
        const rating = Number(order.rating);

        if (rating >= 4) {
            positive++;
        } else if (rating === 3) {
            neutral++;
        } else if (rating <= 2) {
            negative++;
        }
    });

    const customerSentiment = {
        positive: {
            count: positive,
            percentage:
                ratedOrdersCount > 0
                    ? (positive / ratedOrdersCount) * 100
                    : 0,
        },

        neutral: {
            count: neutral,
            percentage:
                ratedOrdersCount > 0
                    ? (neutral / ratedOrdersCount) * 100
                    : 0,
        },

        negative: {
            count: negative,
            percentage:
                ratedOrdersCount > 0
                    ? (negative / ratedOrdersCount) * 100
                    : 0,
        },
    };

    // =========================
    // WORKER QUALITY
    // =========================

    const workerStats = {};

    ratedOrders.forEach((order) => {
        if (!order.worker) return;

        const workerId = order.worker._id.toString();

        if (!workerStats[workerId]) {
            workerStats[workerId] = {
                workerId,
                name: order.worker.name,
                phone: order.worker.phone,
                orders: 0,
                totalRating: 0,
                positive: 0,
                neutral: 0,
                negative: 0,
            };
        }

        const worker = workerStats[workerId];

        const rating = Number(order.rating) || 0;

        worker.orders++;
        worker.totalRating += rating;

        if (rating >= 4) {
            worker.positive++;
        } else if (rating === 3) {
            worker.neutral++;
        } else if (rating <= 2) {
            worker.negative++;
        }
    });

    const workerQuality = Object.values(workerStats)
        .map((worker) => ({
            workerId: worker.workerId,
            name: worker.name,
            phone: worker.phone,

            orders: worker.orders,

            averageRating:
                worker.orders > 0
                    ? worker.totalRating / worker.orders
                    : 0,

            positive: worker.positive,
            neutral: worker.neutral,
            negative: worker.negative,
        }))
        .sort(
            (a, b) =>
                b.averageRating - a.averageRating
        );

    // =========================
    // FEEDBACK
    // =========================

    const recentFeedback = ratedOrders
        .filter(
            (order) =>
                order.feedback &&
                order.feedback.trim()
        )
        .slice(0, 20)
        .map((order) => ({
            orderId: order._id,

            customerName:
                order.customerName,

            rating: order.rating,

            feedback:
                order.feedback,

            worker: order.worker
                ? {
                    name:
                        order.worker.name,
                    phone:
                        order.worker.phone,
                }
                : null,

            ratedAt:
                order.ratedAt,
        }));

    // =========================
    // RESPONSE
    // =========================

    res.status(200).json({
        status: 'success',

        data: {
            period,

            from: startDate,
            to: endDate,

            csiScore,

            averageRating,

            ratedOrders:
                ratedOrdersCount,

            ratingDistribution:
                formattedRatingDistribution,

            customerSentiment,

            workerQuality,

            recentFeedback,
        },
    });
});