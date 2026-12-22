const monthly = require('../utils/monthlyExpenses');
const Expense = require('../models/Expense');
const catchAsync = require('../utils/catchAsync');
const appError = require('../utils/appError');

// ==========================================
// Create Expense
// ==========================================

exports.createExpense = catchAsync(async (req, res, next) => {
    const { title, category, amount, date, description } = req.body;

    const fields = {
        title,
        category,
        amount,
        date,
        description,
    };
    const expense = req.body.recurrence !== undefined
        ? await Expense.db.transaction(async session => {
            const source = await new Expense(fields).save({ session });
            await monthly.enable(source, req.body.recurrence || {}, session);
            return source;
        })
        : await Expense.create(fields);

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
            rules: await monthly.Rule.find({ cancelledAt: null }),
            stoppedSources: await monthly.Rule.distinct('_id', { cancelledAt: { $ne: null } }),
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

exports.deleteExpense = catchAsync(async (req, res) => {
    await monthly.deleteExpense(req.params.id, req.query.stopRule);
    res.status(204).end();
});

exports.enableMonthly = catchAsync(async (req, res) => {
    const source = await Expense.findById(req.params.id);
    if (!source) throw new appError('Expense not found', 404);
    const rule = await monthly.enable(source, req.body || {});
    res.status(201).json({ status: 'success', data: { rule } });
});

exports.updateMonthly = catchAsync(async (req, res) => {
    await monthly.processRule(req.params.id, req.body || {});
    res.json({ status: 'success' });
});
