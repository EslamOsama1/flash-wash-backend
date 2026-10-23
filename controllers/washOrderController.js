const WashOrder = require('../models/WashOrder');
const catchAsync = require('../utils/catchAsync');
const appError = require('../utils/appError')
const Package = require('../models/Package');
const Helper = require('../models/Helper');
const mongoose = require('mongoose');
const { sendWhatsAppMessage } = require('../services/whatsappService');
const multer = require('multer');
const {
    uploadPaymentImage,
    uploadBeforeWashImage,
    uploadAfterWashImage,
} = require('../utils/cloudinary');
const { extractPaymentData } = require('../utils/gemini');
const BusinessSetting = require('../models/BusinessSetting');
const PaymentSetting = require('../models/PaymentSetting');

const isBusinessOpen = (openingTime, closingTime) => {
    const now = new Date();

    const currentTime = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Africa/Cairo',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
    }).format(now);

    // Normal working hours
    if (openingTime < closingTime) {
        return (
            currentTime >= openingTime &&
            currentTime < closingTime
        );
    }

    // Overnight working hours
    return (
        currentTime >= openingTime ||
        currentTime < closingTime
    );
};

const multerStorage = multer.memoryStorage();

const multerFilter = (req, file, cb) => {
    if (file.mimetype.startsWith('image')) {
        cb(null, true)
    } else {
        cb(new appError('Not an image! please upload only images', 400), false)
    }
}

const upload = multer({
    storage: multerStorage,
    fileFilter: multerFilter
})

exports.uploadPaymentScreenshot = upload.single('photo')
exports.uploadBeforePhotos = upload.array('photos', 2);
exports.uploadAfterPhotos = upload.array('photos', 2);

exports.getMyActiveWash = catchAsync(async (req, res, next) => {
    if (!req.user || !req.user.id) {
        return next(
            new appError('Authenticated worker not found', 401)
        );
    }

    const washOrder = await WashOrder.findOne({
        worker: req.user.id,
        status: 'washing',
    })
        .populate('package', 'name price')
        .populate('worker', 'name phone');

    res.status(200).json({
        status: 'success',
        data: {
            washOrder,
        },
    });
});

exports.createWashOrder = catchAsync(async (req, res, next) => {
    const {
        customerName,
        phone,
        car,
        plateNumber,
        package: packageId,
        addOns = [],
        helper: helperId,
    } = req.body;

    const basePackage = await Package.findOne({ _id: packageId, type: 'base', isActive: true, });

    if (!basePackage) {
        return next(new appError('Base package not found', 404));
    }

    const addOnPackages = await Package.find({ _id: { $in: addOns }, type: 'add_on', isActive: true });

    if (addOnPackages.length !== addOns.length) {
        return next(new appError('One or more add-ons are invalid', 400));
    }

    const businessSettings = await BusinessSetting.findOne();

    if (!businessSettings) {
        return next(
            new appError('Business settings not found', 500)
        );
    }

    if (
        !isBusinessOpen(
            businessSettings.openingTime,
            businessSettings.closingTime
        )
    ) {
        return next(
            new appError(
                `The car wash is currently closed. Working hours are from ${businessSettings.openingTime} to ${businessSettings.closingTime}.`,
                400
            )
        );
    }
    console.log('Received helperId:', helperId);
    console.log('helperId type:', typeof helperId);

    let selectedHelper = null;

    if (helperId) {
        if (!mongoose.isValidObjectId(helperId)) {
            return next(new appError('Invalid helper ID', 400));
        }

        selectedHelper = await Helper.findOne({
            _id: helperId,
            isActive: true,
        });

        if (!selectedHelper) {
            return next(
                new appError('Selected helper not found or inactive', 400)
            );
        }
    }

    const totalPrice =
        basePackage.price +
        addOnPackages.reduce((total, addOn) => total + addOn.price, 0);


    const newOrder = await WashOrder.create({
        customerName,
        phone,
        car,
        plateNumber,
        helper: selectedHelper?._id,
        package: basePackage._id,

        packagePrice: basePackage.price,
        packageCost: basePackage.cost,

        addOns: addOnPackages.map((addOn) => addOn._id),

        addOnSnapshots: addOnPackages.map((addOn) => ({
            name: addOn.name,
            price: addOn.price,
            cost: addOn.cost,
        })),
        workerCommission: businessSettings.workerCommission,
        cafeCommission: businessSettings.cafeCommission,

        totalPrice,
    });
    res.status(201).json({
        status: 'success',
        data: {
            newOrder
        },
    });
});

exports.getWashOrder = catchAsync(async (req, res, next) => {
    const washOrder = await WashOrder.findById(req.params.id);

    if (!washOrder) {
        return next(new appError('Wash order not found', 404));
    }

    res.status(200).json({
        status: 'success',
        data: {
            washOrder,
        },
    });
});


const parseArabicTransactionDate = (date, time) => {
    if (!date || !time) return null;

    const months = {
        // Arabic month names
        يناير: 1,
        فبراير: 2,
        مارس: 3,
        أبريل: 4,
        ابريل: 4,
        مايو: 5,
        يونيو: 6,
        يوليو: 7,
        أغسطس: 8,
        اغسطس: 8,
        سبتمبر: 9,
        أكتوبر: 10,
        اكتوبر: 10,
        نوفمبر: 11,
        ديسمبر: 12,

        // English month names
        jan: 1,
        january: 1,
        feb: 2,
        february: 2,
        mar: 3,
        march: 3,
        apr: 4,
        april: 4,
        may: 5,
        jun: 6,
        june: 6,
        jul: 7,
        july: 7,
        aug: 8,
        august: 8,
        sep: 9,
        sept: 9,
        september: 9,
        oct: 10,
        october: 10,
        nov: 11,
        november: 11,
        dec: 12,
        december: 12,
    };

    const normalizeDigits = (value) =>
        String(value)
            .replace(/[٠-٩]/g, (digit) =>
                '٠١٢٣٤٥٦٧٨٩'.indexOf(digit)
            )
            .replace(/[۰-۹]/g, (digit) =>
                '۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)
            )
            .trim();

    const normalizedDate = normalizeDigits(date);

    // Supports: 22 أكتوبر 2026, 04 Oct 2026, 04 October 2026
    const dateMatch = normalizedDate.match(
        /^(\d{1,2})\s+([^\s]+)\s+(\d{4})$/i
    );

    if (!dateMatch) return null;

    const [, dayText, monthText, yearText] = dateMatch;
    const day = Number(dayText);
    const year = Number(yearText);
    const month = months[monthText.toLowerCase()];

    if (!month || day < 1 || day > 31) return null;

    const normalizedTime = normalizeDigits(time);

    // Supports: 10:00 م, 10:00 ص, 10:37 PM, 10:37 AM, 22:37
    const timeMatch = normalizedTime.match(
        /^(\d{1,2}):(\d{2})\s*(ص|م|AM|PM)?$/i
    );

    if (!timeMatch) return null;

    let hours = Number(timeMatch[1]);
    const minutes = Number(timeMatch[2]);
    const period = timeMatch[3]?.toUpperCase();

    if (minutes < 0 || minutes > 59) return null;

    if (period) {
        if (hours < 1 || hours > 12) return null;

        if (period === 'م' || period === 'PM') {
            if (hours !== 12) hours += 12;
        } else if (period === 'ص' || period === 'AM') {
            if (hours === 12) hours = 0;
        }
    } else if (hours < 0 || hours > 23) {
        return null;
    }

    const parsedDate = new Date(
        year,
        month - 1,
        day,
        hours,
        minutes,
        0,
        0
    );

    // Reject invalid calendar dates.
    if (
        parsedDate.getFullYear() !== year ||
        parsedDate.getMonth() !== month - 1 ||
        parsedDate.getDate() !== day
    ) {
        return null;
    }

    return parsedDate;
};


exports.submitPayment = catchAsync(async (req, res, next) => {
    const washOrder = await WashOrder.findById(req.params.id);

    if (!washOrder) {
        return next(new appError('Wash order not found', 404));
    }

    if (washOrder.status !== 'pending') {
        return next(
            new appError(
                'Payment can only be submitted for a pending order',
                400
            )
        );
    }

    const { paymentMethod } = req.body;

    if (!['vodafone_cash', 'instapay', 'cash'].includes(paymentMethod)) {
        return next(new appError('Invalid payment method', 400));
    }

    // Cash requires manager approval.
    if (paymentMethod === 'cash') {
        washOrder.paymentMethod = 'cash';
        washOrder.cashApprovalStatus = 'pending';
        washOrder.paymentStatus = 'pending';
        washOrder.needsAttention = true;
        washOrder.attentionReason =
            'Cash payment requires manager approval';
        washOrder.status = 'pending';

        await washOrder.save();

        return res.status(200).json({
            status: 'success',
            message: 'Cash payment is pending manager approval',
            data: { washOrder },
        });
    }

    if (!req.file) {
        return next(
            new appError('Payment screenshot is required', 400)
        );
    }

    const result = await uploadPaymentImage(req.file.buffer);
    washOrder.paymentScreenshot = result.secure_url;

    const paymentData = await extractPaymentData(
        req.file.buffer,
        req.file.mimetype
    );

    console.log('========== EXTRACTED PAYMENT DATA ==========');
    console.log(JSON.stringify(paymentData, null, 2));
    console.log('========== END PAYMENT DATA ==========');

    // Helper: normalize phone/account values for comparison.
    const normalizeValue = (value) =>
        String(value || '').replace(/[\s+\-()]/g, '').toLowerCase();

    // Send uncertain payments for manual review.
    const requireReview = async (reason) => {
        washOrder.needsAttention = true;
        washOrder.attentionReason = reason;
        washOrder.paymentStatus = 'pending';
        washOrder.paymentMethod = paymentMethod;
        washOrder.cashApprovalStatus = 'not_required';
        washOrder.status = 'pending';

        await washOrder.save();

        return res.status(200).json({
            status: 'success',
            message: 'Payment requires manual review',
            data: {
                washOrder,
                paymentData,
            },
        });
    };

    // 1. Validate amount.
    const amount = Number(paymentData?.amount);

    if (
        !Number.isFinite(amount) ||
        amount <= 0 ||
        amount < washOrder.totalPrice
    ) {
        return await requireReview(
            'Payment amount is missing, invalid, or insufficient'
        );
    }

    // 2. Validate recipient against saved payment settings.
    const settings = await PaymentSetting.findOne();

    if (!settings) {
        return await requireReview(
            'Payment settings could not be found'
        );
    }

    const expectedRecipient =
        paymentMethod === 'vodafone_cash'
            ? settings.vodafoneCashNumber
            : settings.instapayAccount;

    const actualRecipient = paymentData?.receiverPhone;

    if (
        !expectedRecipient ||
        !actualRecipient ||
        normalizeValue(actualRecipient) !==
        normalizeValue(expectedRecipient)
    ) {
        return await requireReview(
            'Recipient account is missing or does not match payment settings'
        );
    }

    // 3. Validate transaction date/time if both are available.
    // Supported formats must be confirmed against Gemini's actual output.
    // 3. Validate transaction date and time.
    if (!paymentData?.date || !paymentData?.time) {
        return await requireReview(
            'Transaction date or time is missing from payment screenshot'
        );
    }

    const transactionDate = parseArabicTransactionDate(
        paymentData.date,
        paymentData.time
    );

    if (
        !transactionDate ||
        Number.isNaN(transactionDate.getTime())
    ) {
        return await requireReview(
            'Transaction date or time could not be parsed'
        );
    }

    const now = new Date();
    const ageInMs = now.getTime() - transactionDate.getTime();

    if (ageInMs < 0 || ageInMs > 60 * 60 * 1000) {
        return await requireReview(
            'Transaction must be within the last hour'
        );
    }


    // All configured checks passed.
    washOrder.needsAttention = false;
    washOrder.attentionReason = undefined;
    washOrder.paymentMethod = paymentMethod;
    washOrder.cashApprovalStatus = 'not_required';
    washOrder.paymentStatus = 'paid';
    washOrder.paidAt = new Date();
    washOrder.status = 'waiting';

    await washOrder.save();

    return res.status(200).json({
        status: 'success',
        data: {
            washOrder,
            paymentData,
        },
    });
});


// exports.submitPayment = catchAsync(async (req, res, next) => {
//     const washOrder = await WashOrder.findById(req.params.id);

//     if (!washOrder) {
//         return next(new appError('Wash order not found', 404));
//     }

//     if (washOrder.status !== 'pending') {
//         return next(
//             new appError(
//                 'Payment can only be submitted for a pending order',
//                 400
//             )
//         );
//     }

//     const { paymentMethod } = req.body;

//     if (!['vodafone_cash', 'instapay', 'cash'].includes(paymentMethod)) {
//         return next(new appError('Invalid payment method', 400));
//     }

//     // =========================
//     // CASH PAYMENT
//     // =========================
//     if (paymentMethod === 'cash') {
//         washOrder.paymentMethod = 'cash';
//         washOrder.cashApprovalStatus = 'pending';
//         washOrder.paymentStatus = 'pending';
//         washOrder.needsAttention = true;
//         washOrder.attentionReason =
//             'Cash payment requires manager approval';
//         washOrder.status = 'pending';

//         await washOrder.save();

//         return res.status(200).json({
//             status: 'success',
//             message: 'Cash payment is pending manager approval',
//             data: {
//                 washOrder,
//             },
//         });
//     }

//     // =========================
//     // ONLINE PAYMENT
//     // =========================

//     if (!req.file) {
//         return next(
//             new appError('Payment screenshot is required', 400)
//         );
//     }

//     const result = await uploadPaymentImage(req.file.buffer);

//     washOrder.paymentScreenshot = result.secure_url;

//     const paymentData = await extractPaymentData(
//         req.file.buffer,
//         req.file.mimetype
//     );

//     if (
//         !paymentData.amount ||
//         paymentData.amount < washOrder.totalPrice
//     ) {
//         washOrder.needsAttention = true;
//         washOrder.attentionReason =
//             'Payment amount is insufficient';
//         washOrder.paymentStatus = 'pending';
//         washOrder.paymentMethod = paymentMethod;
//         washOrder.cashApprovalStatus = 'not_required';
//         washOrder.status = 'pending';

//         await washOrder.save();

//         return res.status(200).json({
//             status: 'success',
//             message: 'Payment requires manual review',
//             data: {
//                 washOrder,
//                 paymentData,
//             },
//         });
//     }

//     washOrder.needsAttention = false;
//     washOrder.attentionReason = undefined;
//     washOrder.paymentMethod = paymentMethod;
//     washOrder.cashApprovalStatus = 'not_required';
//     washOrder.paymentStatus = 'paid';
//     washOrder.paidAt = new Date();
//     washOrder.status = 'waiting';

//     await washOrder.save();

//     res.status(200).json({
//         status: 'success',
//         data: {
//             washOrder,
//             paymentData,
//         },
//     });
// });

exports.getWaitingOrders = catchAsync(async (req, res, next) => {
    const washOrders = await WashOrder.find({
        status: 'waiting',
        paymentStatus: 'paid',
    }).sort({ createdAt: 1 });

    res.status(200).json({
        status: 'success',
        results: washOrders.length,
        data: {
            washOrders,
        },
    });
})

exports.startWash = catchAsync(async (req, res, next) => {
    const washOrder = await WashOrder.findById(req.params.id);

    if (!washOrder) {
        return next(new appError('Wash order not found', 404));
    }

    if (!req.files || req.files.length !== 2) {
        return next(
            new appError('Exactly 2 before photos are required', 400)
        );
    }

    if (!req.user || !req.user.id) {
        return next(
            new appError('Authenticated worker not found', 401)
        );
    }


    const beforePhotos = await Promise.all(
        req.files.map(async (file) => {
            const result = await uploadBeforeWashImage(file.buffer);
            return result.secure_url;
        })
    );

    washOrder.worker = req.user.id;
    washOrder.beforePhotos = beforePhotos;
    washOrder.startedAt = new Date();
    washOrder.status = 'washing';

    await washOrder.save();

    res.status(200).json({
        status: 'success',
        data: {
            washOrder,
        },
    });
})


exports.finishWash = catchAsync(async (req, res, next) => {
    const washOrder = await WashOrder.findById(req.params.id);

    if (!washOrder) {
        return next(
            new appError('Wash order not found', 404)
        );
    }

    if (!req.user || !req.user.id) {
        return next(
            new appError('Authenticated worker not found', 401)
        );
    }

    if (
        washOrder.worker &&
        washOrder.worker._id.toString() !== req.user.id.toString()
    ) {
        return next(
            new appError('You are not assigned to this wash order', 403)
        );
    }

    if (washOrder.status === 'completed') {
        return next(
            new appError('This wash order is already completed', 400)
        );
    }

    if (!req.files || req.files.length !== 2) {
        return next(
            new appError('Exactly 2 after photos are required', 400)
        );
    }

    // Upload after-wash photos
    const afterPhotos = await Promise.all(
        req.files.map(async (file) => {
            const result = await uploadAfterWashImage(file.buffer);
            return result.secure_url;
        })
    );

    // Update order
    washOrder.afterPhotos = afterPhotos;
    washOrder.completedAt = new Date();
    washOrder.status = 'completed';

    // Schedule WhatsApp notification after 10 minutes
    washOrder.whatsappSendAt = new Date(
        Date.now() + 10 * 60 * 1000
    );

    washOrder.whatsappNotificationStatus = 'pending';

    await washOrder.save();

    res.status(200).json({
        status: 'success',
        whatsappNotification: 'scheduled',
        data: {
            washOrder,
        },
    });

});

exports.approvePayment = catchAsync(async (req, res, next) => {
    const washOrder = await WashOrder.findById(req.params.id);

    if (!washOrder) {
        return next(new appError('Wash order not found', 404));
    }

    if (!washOrder.needsAttention) {
        return next(
            new appError('This order does not require manual review', 400)
        );
    }

    // Cash payments do not require a payment screenshot.
    if (
        washOrder.paymentMethod !== 'cash' &&
        !washOrder.paymentScreenshot
    ) {
        return next(
            new appError('Payment screenshot not found', 400)
        );
    }

    washOrder.needsAttention = false;
    washOrder.attentionReason = undefined;
    washOrder.paymentStatus = 'paid';
    washOrder.paidAt = new Date();
    washOrder.status = 'waiting';

    await washOrder.save();

    res.status(200).json({
        status: 'success',
        message: 'Payment approved successfully',
        data: {
            washOrder,
        },
    });
});

exports.rejectPayment = catchAsync(async (req, res, next) => {
    const washOrder = await WashOrder.findById(req.params.id);

    if (!washOrder) {
        return next(new appError('Wash order not found', 404));
    }

    if (!washOrder.needsAttention) {
        return next(
            new appError(
                'This order does not require manual review',
                400
            )
        );
    }

    washOrder.needsAttention = false;
    washOrder.attentionReason = 'Payment rejected by manager';
    washOrder.paymentStatus = 'pending';
    washOrder.status = 'cancelled';

    await washOrder.save();

    res.status(200).json({
        status: 'success',
        message: 'Order cancelled successfully',
        data: {
            washOrder,
        },
    });
});

exports.submitRating = async (req, res, next) => {
    try {
        const { rating, feedback } = req.body;

        if (!rating || rating < 1 || rating > 5) {
            return res.status(400).json({
                status: 'fail',
                message: 'Rating must be between 1 and 5',
            });
        }

        const washOrder = await WashOrder.findById(req.params.id);

        if (!washOrder) {
            return res.status(404).json({
                status: 'fail',
                message: 'Wash order not found',
            });
        }

        if (washOrder.status !== 'completed') {
            return res.status(400).json({
                status: 'fail',
                message: 'You can rate only completed orders',
            });
        }

        if (washOrder.rating) {
            return res.status(400).json({
                status: 'fail',
                message: 'This order has already been rated',
            });
        }

        washOrder.rating = Number(rating);
        washOrder.feedback = feedback?.trim() || undefined;
        washOrder.ratedAt = new Date();

        await washOrder.save();

        res.status(200).json({
            status: 'success',
            message: 'Rating submitted successfully',
            data: {
                order: washOrder,
            },
        });
    } catch (err) {
        next(err);
    }
};

exports.getOrderHistory = catchAsync(async (req, res, next) => {
    const { month } = req.query;

    let filter = {};

    // Filter by month if provided
    if (month) {
        if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
            return next(
                new appError(
                    'Invalid month format. Use YYYY-MM',
                    400
                )
            );
        }

        const [year, monthNumber] = month
            .split('-')
            .map(Number);

        const startDate = new Date(
            year,
            monthNumber - 1,
            1,
            0,
            0,
            0,
            0
        );

        const endDate = new Date(
            year,
            monthNumber,
            1,
            0,
            0,
            0,
            0
        );

        filter.createdAt = {
            $gte: startDate,
            $lt: endDate,
        };
    }

    const washOrders = await WashOrder.find(filter)
        .populate('package', 'name price cost')
        .populate('worker', 'name phone')
        .sort({ createdAt: -1 });

    res.status(200).json({
        status: 'success',
        results: washOrders.length,
        data: {
            washOrders,
        },
    });
});