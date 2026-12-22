const mongoose = require('mongoose');

const expenseSchema = new mongoose.Schema(
    {
        occurrence: { type: String, immutable: true },
        title: {
            type: String,
            required: [true, 'Expense title is required'],
            trim: true,
        },

        category: {
            type: String,
            enum: [
                'cleaning_supplies',
                'electricity',
                'water',
                'maintenance',
                'salaries',
                'rent',
                'other',
            ],
            required: [true, 'Expense category is required'],
        },

        amount: {
            type: Number,
            required: [true, 'Expense amount is required'],
            min: [0, 'Expense amount cannot be negative'],
        },

        date: {
            type: Date,
            required: [true, 'Expense date is required'],
            default: Date.now,
        },

        description: {
            type: String,
            trim: true,
        },
    },
    {
        timestamps: true,
    }
);

expenseSchema.index({ occurrence: 1 }, { unique: true, sparse: true });

const Expense = mongoose.model('Expense', expenseSchema);

module.exports = Expense;