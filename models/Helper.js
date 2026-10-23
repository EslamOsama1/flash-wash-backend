const mongoose = require('mongoose');

const helperSchema = new mongoose.Schema(
    {
        name: {
            type: String,
            required: [true, 'Helper name is required'],
            trim: true,
        },

        isActive: {
            type: Boolean,
            default: true,
        },
    },
    {
        timestamps: true,
    }
);

const Helper = mongoose.model('Helper', helperSchema);

module.exports = Helper;