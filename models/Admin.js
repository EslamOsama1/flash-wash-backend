const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const adminSchema = new mongoose.Schema(
    {
        username: {
            type: String,
            required: [true, 'Username is required'],
            unique: true,
            trim: true,
        },

        password: {
            type: String,
            required: [true, 'Password is required'],
            minlength: 6,
            select: false,
        },
        role: {
            type: String,
            enum: ['admin', 'operational_manager'],
            default: 'admin',
        },
    },
    {
        timestamps: true,
    }
);

// Hash password before saving
adminSchema.pre('save', async function () {
    if (!this.isModified('password')) return;

    this.password = await bcrypt.hash(this.password, 12);
});

// Compare password during login
adminSchema.methods.correctPassword = async function (
    candidatePassword,
    adminPassword
) {
    return await bcrypt.compare(
        candidatePassword,
        adminPassword
    );
};

const Admin = mongoose.model('Admin', adminSchema);

module.exports = Admin;