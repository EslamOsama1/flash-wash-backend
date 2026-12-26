const { indexOptions } = require('../utils/checkout');
const mongoose = require('mongoose');
const appError = require('../utils/appError');

const washOrderSchema = new mongoose.Schema(
    {
        customerName: {
            type: String,
            required: true,
            trim: true,
        },

        phone: {
            type: String,
            required: true,
            trim: true,
        },

        car: {
            type: String,
            required: true,
            trim: true,
        },

        plateNumber: {
            type: String,
            required: true,
            trim: true,
        },

        package: {
            type: mongoose.Schema.ObjectId,
            ref: "Package",
            required: [true, "Base Package is required!!"],
        },
        worker: {
            type: mongoose.Schema.ObjectId,
            ref: 'Worker',
        },

        addOns: [
            {
                type: mongoose.Schema.Types.ObjectId,
                ref: 'Package',
            },
        ],
        addOnSnapshots: [
            {
                name: {
                    type: String,
                    required: true,
                },

                price: {
                    type: Number,
                    required: true,
                    min: 0,
                },

                workerCommission: { type: Number, min: 0, default: 0 },
                cafeCommission: { type: Number, min: 0, default: 0 },

                cost: {
                    type: Number,
                    required: true,
                    min: 0,
                },
            },
        ],
        packagePrice: {
            type: Number,
            required: true,
            min: [0, 'Package price cannot be negative'],
        },

        packageCost: {
            type: Number,
            required: true,
            min: [0, 'Package cost cannot be negative'],
        },

        workerCommission: {
            type: Number,
            required: true,
            min: [0, 'Worker commission cannot be negative'],
        },

        cafeCommission: {
            type: Number,
            required: true,
            min: [0, 'Cafe commission cannot be negative'],
        },

        totalPrice: {
            type: Number,
            required: true,
            min: [0, 'Total price cannot be negative'],
        },

        paymentMethod: {
            type: String,
            enum: ['vodafone_cash', 'instapay', 'cash'],
        },

        cashApprovalStatus: {
            type: String,
            enum: ['not_required', 'pending', 'approved', 'rejected'],
            default: 'not_required',
        },

        paymentScreenshot: {
            type: String,
        },
        paymentReference: {
            type: String,
            select: false,
            transform: () => undefined,
        },
        status: {
            type: String,
            enum: ['pending', 'waiting', 'washing', 'completed', 'cancelled'],
            default: 'pending',
        },

        paymentStatus: {
            type: String,
            enum: ['pending', 'paid'],
            default: 'pending',
        },

        paidAt: {
            type: Date,
        },

        needsAttention: {
            type: Boolean,
            default: false,
        },

        attentionReason: {
            type: String,
        },
        rating: {
            type: Number,
            min: 1,
            max: 5,
        },

        feedback: {
            type: String,
            trim: true,
            maxlength: 500,
        },

        ratedAt: {
            type: Date,
        },
        helper: {
            type: mongoose.Schema.ObjectId,
            ref: 'Helper',
        },
        beforePhotos: [String],

        afterPhotos: [String],

        checkoutHash: { type: String, select: false, immutable: true, transform: () => undefined },
        checkoutProof: { type: String, select: false, immutable: true, transform: () => undefined },
        cancellationTokenHash: {
            type: String,
            select: false,
            transform: () => undefined,
        },
        cancellationRequestedAt: Date,
        cancellationApprovedAt: Date,
        cancellationApprovedBy: {
            type: mongoose.Schema.ObjectId,
            ref: 'Admin',
            select: false,
        },

        startedAt: Date,

        completedAt: Date,

        whatsappSendAt: Date,

        whatsappSentAt: Date,

        whatsappNotificationStatus: {
            type: String,
            enum: ['pending', 'processing', 'sent', 'invalid_recipient'],
            default: 'pending',
        },
    },
    {
        timestamps: true,
    }
);

washOrderSchema.pre(/^find/, function () {
    this.populate({
        path: "package",
        select: "name price"
    });
    this.populate({
        path: "addOns",
        select: "name price"
    });
    this.populate({
        path: "worker",
        select: "name phone"
    });
    this.populate({
        path: "helper",
        select: "name"
    });
})

washOrderSchema.index({ checkoutHash: 1 }, indexOptions);

washOrderSchema.index(
    { paymentMethod: 1, paymentReference: 1 },
    {
        name: 'unique_paid_transfer',
        unique: true,
        partialFilterExpression: {
            paymentStatus: 'paid',
            paymentReference: { $type: 'string' },
        },
    }
);

washOrderSchema.methods.savePendingOrder = async function (conditions = {}) {
    this.$where = { ...conditions, status: 'pending' };
    try {
        return await this.save();
    } catch (error) {
        if (error instanceof mongoose.Error.DocumentNotFoundError ||
            error instanceof mongoose.Error.VersionError) {
            throw new appError('This order is no longer pending', 409);
        }
        throw error;
    }
};

washOrderSchema.methods.recordPayment = async function (conditions) {
    this.needsAttention = false;
    this.attentionReason = undefined;
    this.paymentStatus = 'paid';
    this.paidAt = new Date();
    this.status = 'waiting';
    if (this.paymentMethod === 'cash') this.cashApprovalStatus = 'approved';

    try {
        return await this.savePendingOrder(conditions);
    } catch (error) {
        if (error.code === 11000 && error.keyPattern?.paymentReference === 1) {
            const duplicate = new appError('This transfer reference is already recorded for another order', 409);
            duplicate.code = 'DUPLICATE_TRANSFER';
            throw duplicate;
        }
        throw error;
    }
};

const WashOrder = mongoose.model('WashOrder', washOrderSchema);

module.exports = WashOrder;
