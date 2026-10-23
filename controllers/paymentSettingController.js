const PaymentSetting = require('../models/PaymentSetting');
const catchAsync = require('../utils/catchAsync');
const appError = require('../utils/appError');

exports.createPaymentSetting = catchAsync(async (req, res, next) => {
    const {
        vodafoneCashNumber,
        instapayAccount,
    } = req.body;

    if (!vodafoneCashNumber || !instapayAccount) {
        return next(
            new appError(
                'Vodafone Cash number and InstaPay account are required',
                400
            )
        );
    }

    const existingSetting = await PaymentSetting.findOne();

    if (existingSetting) {
        return next(
            new appError(
                'Payment settings already exist. Use update instead.',
                400
            )
        );
    }

    const paymentSetting = await PaymentSetting.create({
        vodafoneCashNumber,
        instapayAccount,
    });

    res.status(201).json({
        status: 'success',
        data: {
            paymentSetting,
        },
    });
});

exports.getPaymentSetting = catchAsync(async (req, res, next) => {
    const paymentSetting = await PaymentSetting.findOne();

    if (!paymentSetting) {
        return next(new appError('Payment setting not found', 404));
    }

    res.status(200).json({
        status: 'success',
        data: {
            paymentSetting,
        },
    });
});

exports.updatePaymentSetting = catchAsync(async (req, res, next) => {
    const {
        vodafoneCashNumber,
        instapayAccount,
    } = req.body;

    if (!vodafoneCashNumber || !instapayAccount) {
        return next(
            new appError(
                'Vodafone Cash number and InstaPay account are required',
                400
            )
        );
    }

    const paymentSetting = await PaymentSetting.findOneAndUpdate(
        {},
        {
            vodafoneCashNumber,
            instapayAccount,
        },
        {
            new: true,
            runValidators: true,
        }
    );

    if (!paymentSetting) {
        return next(
            new appError('Payment setting not found', 404)
        );
    }

    res.status(200).json({
        status: 'success',
        data: {
            paymentSetting,
        },
    });
});