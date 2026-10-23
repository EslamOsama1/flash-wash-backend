const mongoose = require('mongoose');

const paymentSettingSchema = new mongoose.Schema(
    {
        vodafoneCashNumber: {
            type: String,
            required: true,
            trim: true,
        },

        instapayAccount: {
            type: String,
            required: true,
            trim: true,
        },
    },
    {
        timestamps: true,
    }
);

const PaymentSetting = mongoose.model(
    'PaymentSetting',
    paymentSettingSchema
);

module.exports = PaymentSetting;