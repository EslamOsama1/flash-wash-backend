const mongoose = require('mongoose');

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

        startedAt: Date,

        completedAt: Date,

        whatsappSendAt: Date,

        whatsappSentAt: Date,

        whatsappNotificationStatus: {
            type: String,
            enum: ['pending', 'processing', 'sent'],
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

const WashOrder = mongoose.model('WashOrder', washOrderSchema);

module.exports = WashOrder;