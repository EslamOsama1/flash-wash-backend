const Expense = require('../models/Expense');
const catchAsync = require('../utils/catchAsync');
const appError = require('../utils/appError');

// ==========================================
// Create Expense
// ==========================================

exports.createExpense = catchAsync(async (req, res, next) => {
    const { title, category, amount, date, description } = req.body;

    const expense = await Expense.create({
        title,
        category,
        amount,
        date,
        description,
    });

    res.status(201).json({
        status: 'success',
        data: {
            expense,
        },
    });
});

// ==========================================
// Get All Expenses
// ==========================================

exports.getAllExpenses = catchAsync(async (req, res, next) => {
    const expenses = await Expense.find().sort({
        date: -1,
        createdAt: -1,
    });

    res.status(200).json({
        status: 'success',
        results: expenses.length,
        data: {
            expenses,
        },
    });
});

// ==========================================
// Get One Expense
// ==========================================

exports.getExpense = catchAsync(async (req, res, next) => {
    const expense = await Expense.findById(req.params.id);

    if (!expense) {
        return next(new appError('Expense not found', 404));
    }

    res.status(200).json({
        status: 'success',
        data: {
            expense,
        },
    });
});

// ==========================================
// Update Expense
// ==========================================

exports.updateExpense = catchAsync(async (req, res, next) => {
    const { title, category, amount, date, description } = req.body;

    const expense = await Expense.findByIdAndUpdate(
        req.params.id,
        {
            title,
            category,
            amount,
            date,
            description,
        },
        {
            new: true,
            runValidators: true,
        }
    );

    if (!expense) {
        return next(new appError('Expense not found', 404));
    }

    res.status(200).json({
        status: 'success',
        data: {
            expense,
        },
    });
});

// ==========================================
// Delete Expense
// ==========================================

exports.deleteExpense = catchAsync(async (req, res, next) => {
    const expense = await Expense.findByIdAndDelete(
        req.params.id
    );

    if (!expense) {
        return next(new appError('Expense not found', 404));
    }

    res.status(204).json({
        status: 'success',
        data: null,
    });
});