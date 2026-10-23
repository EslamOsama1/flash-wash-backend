const mongoose = require('mongoose');

const businessSettingSchema = new mongoose.Schema(
    {
        workerCommission: {
            type: Number,
            required: true,
            min: [0, 'Worker commission cannot be negative'],
            default: 15,
        },

        cafeCommission: {
            type: Number,
            required: true,
            min: [0, 'Cafe commission cannot be negative'],
            default: 10,
        },

        openingTime: {
            type: String,
            required: true,
            default: '14:30',
            match: [
                /^([01]\d|2[0-3]):([0-5]\d)$/,
                'Invalid opening time format',
            ],
        },

        closingTime: {
            type: String,
            required: true,
            default: '22:30',
            match: [
                /^([01]\d|2[0-3]):([0-5]\d)$/,
                'Invalid closing time format',
            ],
        },

        weeklyDaysOff: {
            type: [Number],
            default: [5, 6],
            validate: {
                validator: function (days) {
                    return days.every(
                        (day) =>
                            Number.isInteger(day) &&
                            day >= 0 &&
                            day <= 6
                    );
                },
                message: 'Invalid weekly day off',
            },
        },

        // Car wash location selected by Admin
        location: {
            latitude: {
                type: Number,
                min: -90,
                max: 90,
            },

            longitude: {
                type: Number,
                min: -180,
                max: 180,
            },
        },
        logo: {
            url: {
                type: String,
                default: null,
            },
            publicId: {
                type: String,
                default: null,
            },
        },

        // Allowed worker attendance distance in meters
        attendanceRadius: {
            type: Number,
            min: 1,
            default: 100,
        },

        // Allowed customer service distance in meters
        customerServiceRadius: {
            type: Number,
            min: 1,
            default: 100,
        },
    },
    {
        timestamps: true,
    }
);

const BusinessSetting = mongoose.model(
    'BusinessSetting',
    businessSettingSchema
);

module.exports = BusinessSetting;
