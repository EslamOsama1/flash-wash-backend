const mongoose = require('mongoose');

const packageSchema = new mongoose.Schema(
    {
        name: {
            type: String,
            required: [true, 'Package name is required'],
            unique: [true, 'Package name must be unique'],
            trim: true,
        },

        type: {
            type: String,
            enum: ['base', 'add_on'],
            required: [true, 'Package type is required'],
        },

        price: {
            type: Number,
            required: [true, 'Package price is required'],
            min: [0, 'Package price cannot be negative'],
        },

        cost: {
            type: Number,
            required: [true, 'Package cost is required'],
            min: [0, 'Package cost cannot be negative'],
            default: 0,
        },

        duration: {
            type: Number,
            required: [true, 'Package duration is required'],
            min: [1, 'Package duration must be at least 1 minute'],
        },

        description: {
            type: String,
            trim: true,
        },

        isActive: {
            type: Boolean,
            default: true,
        },
        image: {
            url: {
                type: String,
                default: null,
            },
            publicId: {
                type: String,
                default: null,
            },
        },
    },
    {
        timestamps: true,
    }
);

const Package = mongoose.model('Package', packageSchema);

module.exports = Package;