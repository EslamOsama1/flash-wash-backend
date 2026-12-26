const { checkoutIdentity, replayOrder } = require('../utils/checkout');
const WashOrder = require('../models/WashOrder');
const Attendance = require('../models/Attendance');
const workerTransition = require('../utils/workerTransition');
const catchAsync = require('../utils/catchAsync');
const appError = require('../utils/appError')
const Package = require('../models/Package');
const Helper = require('../models/Helper');
const mongoose = require('mongoose');
const { createHash, randomBytes } = require('node:crypto');
const multer = require('multer');
const {
    uploadPaymentImage,
    uploadBeforeWashImage,
    uploadAfterWashImage,
    deleteCloudinaryImage,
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

function combinedCommission(field, settings, base, addOns) {
    const general = settings[field] ?? 0;
    const extra = addOns.reduce(
        (sum, item) => sum + (item[field] ?? 0),
        base[field] ?? 0
    );
    if (!extra) return general;
    // Add decimal amounts without storing floating-point noise in the snapshot.
    return Number((general + extra).toFixed(2));
}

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

    const identity = checkoutIdentity(req.body);
    const cancellationToken = identity?.cancellationToken ?? randomBytes(32).toString('hex');
    const respond = (newOrder, status) => res.set('Cache-Control', 'no-store').status(status).json({
        status: 'success', data: { newOrder, cancellationToken },
    });
    if (identity) {
        const previous = await replayOrder(WashOrder, identity);
        if (previous) return respond(previous, 200);
    }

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


    if (identity && req.body.expectedTotal !== totalPrice) {
        return res.status(409).json({
            code: 'PRICE_CHANGED', totalPrice, packagePrice: basePackage.price,
            addOns: addOnPackages.map(({ _id, price }) => ({ _id, price })),
        });
    }

    const fields = {
        checkoutHash: identity?.checkoutHash,
        checkoutProof: identity?.checkoutProof,
        cancellationTokenHash: hashCancellationToken(cancellationToken),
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
            workerCommission: addOn.workerCommission ?? 0,
            cafeCommission: addOn.cafeCommission ?? 0,
        })),
        workerCommission: combinedCommission('workerCommission', businessSettings, basePackage, addOnPackages),
        cafeCommission: combinedCommission('cafeCommission', businessSettings, basePackage, addOnPackages),

        totalPrice,
    };
    try {
        return respond(await WashOrder.create(fields), 201);
    } catch (error) {
        if (identity && error.code === 11000) {
            const winner = await replayOrder(WashOrder, identity);
            if (winner) return respond(winner, 200);
        }
        throw error;
    }
});

function hashCancellationToken(token) {
    return createHash('sha256').update(token).digest('hex');
}

exports.requestCancellation = catchAsync(async (req, res, next) => {
    const { cancellationToken } = req.body || {};
    if (typeof cancellationToken !== 'string' || !/^[a-f0-9]{64}$/.test(cancellationToken)) {
        return next(new appError('تعذر التحقق من ملكية الطلب. تواصل مع الإدارة لإلغائه.', 403));
    }

    const ownership = {
        _id: req.params.id,
        cancellationTokenHash: hashCancellationToken(cancellationToken),
    };
    let washOrder = await WashOrder.findOneAndUpdate(
        { ...ownership, status: 'waiting', cancellationRequestedAt: null },
        { $set: { cancellationRequestedAt: new Date() } },
        { returnDocument: 'after' }
    );

    if (!washOrder) {
        washOrder = await WashOrder.findOne(ownership);
        if (!washOrder) {
            return next(new appError('تعذر التحقق من ملكية الطلب. تواصل مع الإدارة لإلغائه.', 403));
        }
        if (!washOrder.cancellationRequestedAt) {
            const message = ['washing', 'completed'].includes(washOrder.status)
                ? 'الغسيل بدأ بالفعل ومبقاش ممكن تلغي الطلب.'
                : 'حالة الطلب الحالية لا تسمح بطلب الإلغاء.';
            return next(new appError(message, 409));
        }
    }

    res.status(200).json({ status: 'success', data: { washOrder } });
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


const normalizeDigits = (value) =>
    String(value)
        .replace(/[٠-٩]/g, digit => '٠١٢٣٤٥٦٧٨٩'.indexOf(digit))
        .replace(/[۰-۹]/g, digit => '۰۱۲۳۴۵۶۷۸۹'.indexOf(digit))
        .trim();

const normalizePaymentReference = (reference) => {
    if (typeof reference !== 'string') return undefined;
    const normalized = normalizeDigits(reference).replace(/[\s-]/g, '').toUpperCase();
    return /^[A-Z0-9]{1,64}$/.test(normalized) && /\d/.test(normalized)
        ? normalized
        : undefined;
};

const successfulPaymentStatuses = new Set([
    'success', 'successful', 'succeeded', 'completed', 'transaction successful',
    'ناجح', 'ناجحة', 'تم بنجاح', 'تم التحويل بنجاح', 'تمت العملية بنجاح',
]);

const cairoClock = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Cairo',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
    hourCycle: 'h23',
});

const toUtcMillis = (year, month, day, hour, minute, second = 0) => {
    const date = new Date(0);
    date.setUTCFullYear(year, month - 1, day);
    date.setUTCHours(hour, minute, second, 0);
    return date.getTime();
};

const cairoWallTime = (instant) => {
    const parts = Object.fromEntries(cairoClock.formatToParts(instant)
        .map(({ type, value }) => [type, Number(value)]));
    return toUtcMillis(parts.year, parts.month, parts.day, parts.hour, parts.minute, parts.second);
};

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

    if (!month || year < 1 || day < 1 || day > 31) return null;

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

    const wallTime = toUtcMillis(year, month, day, hours, minutes);
    const calendarDate = new Date(wallTime);
    if (calendarDate.getUTCMonth() !== month - 1 || calendarDate.getUTCDate() !== day) return null;

    // Test offsets on both sides of a possible DST change. A skipped wall time
    // has no matching instant, and a repeated wall time has two.
    const dayMs = 24 * 60 * 60 * 1000;
    const offsets = new Set([wallTime - dayMs, wallTime + dayMs]
        .map(instant => cairoWallTime(instant) - instant));
    const matches = [...offsets].map(offset => wallTime - offset)
        .filter(instant => cairoWallTime(instant) === wallTime);
    return matches.length === 1 ? new Date(matches[0]) : null;
};


exports.submitPayment = catchAsync(async (req, res, next) => {
    const washOrder = await WashOrder.findById(req.params.id);

    if (!washOrder) {
        return next(new appError('Wash order not found', 404));
    }

    const sendCurrentOrder = (order, { message, paymentData } = {}) => res.status(200).json({
        status: 'success',
        message,
        data: { washOrder: order, paymentData },
    });
    const paymentAlreadySubmitted = (order) => order?.paymentStatus === 'paid' ||
        (order?.status === 'pending' && order.needsAttention);
    if (paymentAlreadySubmitted(washOrder)) return sendCurrentOrder(washOrder);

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

    // Keep the evidence immutable once a receipt enters manual review.
    const unsubmitted = { needsAttention: { $ne: true } };
    const saveSubmission = async (save) => {
        try {
            return await save();
        } catch (error) {
            if (error.statusCode === 409 && error.code !== 'DUPLICATE_TRANSFER') {
                const current = await WashOrder.findById(req.params.id);
                if (paymentAlreadySubmitted(current)) return current;
            }
            throw error;
        }
    };

    // Cash requires manager approval.
    if (paymentMethod === 'cash') {
        washOrder.paymentMethod = 'cash';
        washOrder.cashApprovalStatus = 'pending';
        washOrder.paymentStatus = 'pending';
        washOrder.needsAttention = true;
        washOrder.attentionReason =
            'Cash payment requires manager approval';
        washOrder.status = 'pending';

        const saved = await saveSubmission(() => washOrder.savePendingOrder(unsubmitted));
        return sendCurrentOrder(saved, saved === washOrder
            ? { message: 'Cash payment is pending manager approval' }
            : undefined);
    }

    if (!req.file) {
        return next(
            new appError('Payment screenshot is required', 400)
        );
    }

    const result = await uploadPaymentImage(req.file.buffer);
    washOrder.paymentScreenshot = result.secure_url;

    let paymentData;
    try {
        paymentData = await extractPaymentData(req.file.buffer, req.file.mimetype);
    } catch {
        paymentData = null;
    }
    washOrder.paymentReference = normalizePaymentReference(paymentData?.transactionId);

    // Helper: normalize phone/account values for comparison.
    const normalizeValue = (value) =>
        String(value || '').replace(/[\s+\-()]/g, '').toLowerCase();

    // Send uncertain payments for manual review.
    const requireReview = async (reason) => {
        washOrder.needsAttention = true;
        washOrder.attentionReason = reason;
        washOrder.paymentStatus = 'pending';
        washOrder.paidAt = undefined;
        washOrder.paymentMethod = paymentMethod;
        washOrder.cashApprovalStatus = 'not_required';
        washOrder.status = 'pending';

        const saved = await saveSubmission(() => washOrder.savePendingOrder(unsubmitted));
        return sendCurrentOrder(saved, saved === washOrder
            ? { message: 'Payment requires manual review', paymentData }
            : undefined);
    };

    if (!paymentData) return requireReview('Payment receipt details could not be read');
    const receiptStatus = typeof paymentData.status === 'string'
        ? paymentData.status.trim().replace(/\s+/g, ' ').toLowerCase()
        : '';
    if (!successfulPaymentStatuses.has(receiptStatus)) {
        return requireReview('Payment receipt does not explicitly show a successful transaction');
    }
    if (!washOrder.paymentReference) {
        return requireReview('A usable transfer reference could not be read from the payment receipt');
    }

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
            'Transaction date or time is invalid or ambiguous in Cairo'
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
    washOrder.paymentMethod = paymentMethod;
    washOrder.cashApprovalStatus = 'not_required';
    try {
        const saved = await saveSubmission(() => washOrder.recordPayment(unsubmitted));
        return sendCurrentOrder(saved, saved === washOrder ? { paymentData } : undefined);
    } catch (error) {
        if (error.code === 'DUPLICATE_TRANSFER') return requireReview(error.message);
        throw error;
    }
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
        cancellationRequestedAt: null,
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
    const eligibleOrder = {
        _id: req.params.id,
        status: 'waiting',
        paymentStatus: 'paid',
        cancellationRequestedAt: null,
    };
    const unavailable = new appError('الطلب لم يعد متاح للغسيل. حدّث قائمة الانتظار.', 409);

    if (!(await WashOrder.exists(eligibleOrder))) return next(unavailable);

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


    const uploads = await Promise.allSettled(
        req.files.map(file => uploadBeforeWashImage(file.buffer))
    );
    const photos = uploads.filter(upload => upload.status === 'fulfilled')
        .map(upload => upload.value);
    const cleanupPhotos = async () => {
        const results = await Promise.allSettled(
            photos.map(photo => deleteCloudinaryImage(photo.public_id))
        );
        for (const result of results) {
            if (result.status === 'rejected') {
                console.error('Could not delete unused before-wash photo:', result.reason);
            }
        }
    };

    const failedUpload = uploads.find(upload => upload.status === 'rejected');
    if (failedUpload) {
        await cleanupPhotos();
        throw failedUpload.reason;
    }

    let washOrder;
    try {
        washOrder = await workerTransition(req.user.id, async () => {
            const stillOpen = await Attendance.exists({
                _id: req.attendance._id,
                worker: req.user.id,
                'checkOut.time': { $exists: false },
            });
            if (!stillOpen) throw new appError('You must check in before starting a wash.', 403);
            return WashOrder.findOneAndUpdate(
                eligibleOrder,
                {
                    $set: {
                        worker: req.user.id,
                        beforePhotos: photos.map(photo => photo.secure_url),
                        startedAt: new Date(),
                        status: 'washing',
                    },
                },
                { returnDocument: 'after' }
            );
        });
    } catch (error) {
        await cleanupPhotos();
        throw error;
    }
    if (!washOrder) {
        await cleanupPhotos();
        return next(unavailable);
    }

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
        !washOrder.worker ||
        washOrder.worker._id.toString() !== req.user.id.toString()
    ) {
        return next(
            new appError('You are not assigned to this wash order', 403)
        );
    }

    if (washOrder.status !== 'washing') {
        return next(
            new appError('Only an active wash can be completed', 409)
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

    const configuredDelay = Number(process.env.WHATSAPP_DELAY_MINUTES);
    const completedAt = washOrder.completedAt.getTime();
    const configuredSendAt = new Date(completedAt + configuredDelay * 60 * 1000);
    washOrder.whatsappSendAt = Number.isInteger(configuredDelay) && configuredDelay >= 1 &&
        !Number.isNaN(configuredSendAt.getTime())
        ? configuredSendAt
        : new Date(completedAt + 10 * 60 * 1000);

    washOrder.whatsappNotificationStatus = 'pending';

    // Recheck ownership and status at write time after the image uploads.
    washOrder.$where = { worker: washOrder.worker._id, status: 'washing' };
    try {
        await washOrder.save();
    } catch (error) {
        if (error instanceof mongoose.Error.DocumentNotFoundError ||
            error instanceof mongoose.Error.VersionError) {
            return next(new appError('This wash is no longer active or assigned to you.', 409));
        }
        throw error;
    }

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

    if (washOrder.status !== 'pending' || !washOrder.needsAttention) {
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

    await washOrder.recordPayment({ needsAttention: true });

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

    if (washOrder.status !== 'pending' || !washOrder.needsAttention) {
        return next(
            new appError(
                'This order does not require manual review',
                400
            )
        );
    }

    washOrder.needsAttention = false;
    washOrder.attentionReason = 'Payment rejected by manager';
    if (washOrder.paymentMethod === 'cash') washOrder.cashApprovalStatus = 'rejected';
    washOrder.paymentStatus = 'pending';
    washOrder.status = 'cancelled';

    await washOrder.savePendingOrder();

    res.status(200).json({
        status: 'success',
        message: 'Order cancelled successfully',
        data: {
            washOrder,
        },
    });
});

const ratingDetailsFields = '_id status beforePhotos afterPhotos rating feedback ratedAt';

const ratingDetails = ({ _id, status, beforePhotos, afterPhotos, rating, feedback, ratedAt }) => ({
    _id,
    status,
    beforePhotos,
    afterPhotos,
    rating,
    feedback,
    ratedAt,
});

exports.getRatingDetails = catchAsync(async (req, res, next) => {
    if (!mongoose.isObjectIdOrHexString(req.params.id)) {
        return next(new appError('Invalid wash order ID', 400));
    }

    const washOrder = await WashOrder.findOne({
        _id: req.params.id,
        status: 'completed',
    }).select(ratingDetailsFields);

    if (!washOrder) {
        return next(new appError('Completed wash order not found', 404));
    }

    res.status(200).json({
        status: 'success',
        data: { washOrder: ratingDetails(washOrder) },
    });
});

exports.submitRating = catchAsync(async (req, res, next) => {
    const { rating, feedback } = req.body ?? {};

    if (!mongoose.isObjectIdOrHexString(req.params.id)) {
        return next(new appError('Invalid wash order ID', 400));
    }

    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
        return next(new appError('Rating must be an integer between 1 and 5', 400));
    }

    if (feedback !== undefined && (typeof feedback !== 'string' || feedback.length > 500)) {
        return next(new appError('Feedback must be a string of at most 500 characters', 400));
    }

    const washOrder = await WashOrder.findOneAndUpdate(
        { _id: req.params.id, status: 'completed', rating: null },
        { $set: { rating, feedback: feedback?.trim() || '', ratedAt: new Date() } },
        { returnDocument: 'after', runValidators: true }
    ).select('_id status rating ratedAt');

    if (!washOrder) {
        const existingOrder = await WashOrder.findById(req.params.id).select('status');
        if (!existingOrder) {
            return next(new appError('Wash order not found', 404));
        }
        if (existingOrder.status !== 'completed') {
            return next(new appError('You can rate only completed orders', 400));
        }
        return next(new appError('This order has already been rated', 409));
    }

    const { _id, status, rating: savedRating, ratedAt } = washOrder;
    res.status(200).json({
        status: 'success',
        message: 'Rating submitted successfully',
        data: { order: { _id, status, rating: savedRating, ratedAt } },
    });
});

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
