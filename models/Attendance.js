const mongoose = require('mongoose');

const attendanceSchema = new mongoose.Schema(
    {
        worker: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'Worker',
            required: true,
        },

        date: {
            type: Date,
            required: true,
            default: Date.now,
        },

        checkIn: {
            time: {
                type: Date,
            },
            latitude: {
                type: Number,
            },
            longitude: {
                type: Number,
            },
        },

        checkOut: {
            time: {
                type: Date,
            },
            latitude: {
                type: Number,
            },
            longitude: {
                type: Number,
            },
        },
    },
    {
        timestamps: true,
    }
);

const Attendance = mongoose.model('Attendance', attendanceSchema);

module.exports = Attendance;