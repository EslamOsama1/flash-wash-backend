const mongoose = require('mongoose');
const Expense = require('../models/Expense');
const AppError = require('./appError');

// The source expense ID is the rule's unique primary key.
const Rule = mongoose.model('MonthlyExpense', new mongoose.Schema({
    _id: mongoose.Schema.Types.ObjectId,
    title: String, category: String, amount: Number, description: String,
    cancelledAt: Date,
    day: Number, first: String, next: String, paused: Boolean,
}, { timestamps: true }));

// Preserve the unique month key after the financial record is removed.
const DeletedOccurrence = mongoose.model('DeletedOccurrence', new mongoose.Schema({
    _id: String,
}));

async function deleteExpense(id, stopRule) {
    if (stopRule === undefined) {
        // Keep ordinary deletion independent of transaction support.
        const ordinary = await Expense.findOneAndDelete({ _id: id, occurrence: { $exists: false } });
        if (ordinary) return;
    }
    await mongoose.connection.transaction(async session => {
        const expense = await Expense.findByIdAndDelete(id, { session });
        if (!expense) throw new AppError('Expense not found', 404);
        const parent = expense.occurrence?.split('/')[0];
        if (stopRule !== undefined) {
            if (typeof stopRule !== 'string' || (stopRule !== expense.id && stopRule !== parent))
                throw new AppError('Schedule does not belong to this expense.', 400);

            // Conflicts with the scheduler's cursor update, forcing a fresh read on retry.
            const result = await Rule.updateOne(
                { _id: stopRule, cancelledAt: null },
                { $set: { cancelledAt: new Date(), paused: true } },
                { session }
            );
            if (!result.matchedCount)
                throw new AppError('Schedule already stopped or missing. Refresh expenses.', 409);
        }
        if (expense.occurrence)
            await new DeletedOccurrence({ _id: expense.occurrence }).save({ session });
    });
}

const cairo = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Africa/Cairo' });
const today = (now = new Date()) => cairo.format(now);

function scheduled(date, day, offset = 0) {
    const [year, month] = date.split('-').map(Number);
    const end = new Date(Date.UTC(year, month + offset, 0));
    end.setUTCDate(Math.min(day, end.getUTCDate()));
    return end.toISOString().slice(0, 10);
}

function checkDay(day) {
    if (!Number.isInteger(day) || day < 1 || day > 31)
        throw new AppError('Select a monthly day from 1 to 31.', 400);
}

function fromSource(source, { day, first }) {
    checkDay(day);
    if (typeof first !== 'string' || !/^[2-9]\d{3}-\d{2}-\d{2}$/.test(first)
        || scheduled(first, day) !== first || first <= today(source.date))
        throw new AppError('Choose the selected day (or month end) after the original expense.', 400);
    const { _id, title, category, amount, description } = source;
    return { _id, title, category, amount, description, day, first, next: first, paused: false };
}

async function enable(source, options, session) {
    try {
        return await new Rule(fromSource(source, options)).save({ session });
    } catch (err) {
        if (err.code === 11000) throw new AppError('This expense already repeats.', 409);
        throw err;
    }
}

function change(rule, body, date) {
    if (typeof body.paused === 'boolean') {
        if (rule.paused && !body.paused && rule.next <= date)
            rule.next = scheduled(date, rule.day) > date
                ? scheduled(date, rule.day) : scheduled(date, rule.day, 1);
        rule.paused = body.paused;
        return;
    }
    const { day, title, amount, category, description } = body;
    checkDay(day);
    if (typeof title !== 'string' || !title.trim() || !Number.isFinite(amount) || amount < 0
        || !Expense.schema.path('category').enumValues.includes(category)
        || typeof description !== 'string')
        throw new AppError('Check the title, amount, category and description.', 400);
    const candidate = scheduled(rule.next < date ? date : rule.next, day);
    const next = candidate <= date || candidate < rule.first
        ? scheduled(rule.next, day, 1) : candidate;
    Object.assign(rule, { day, title: title.trim(), amount, category, description, next });
}

// Drain one month per transaction. Edits and pauses serialize against the
// same cursor, so overdue months retain the terms in effect when due.
async function processRule(id, body) {
    for (;;) {
        const done = await mongoose.connection.transaction(async session => {
            const rule = await Rule.findById(id).session(session);
            if (!rule || rule.cancelledAt) {
                if (body) throw new AppError('Schedule not found.', 404);
                return true;
            }
            const date = today();
            if (rule.paused || rule.next > date) {
                if (body) {
                    change(rule, body, date);
                    await rule.save({ session });
                }
                return true;
            }
            const { title, category, amount, description, next, day } = rule;
            rule.next = scheduled(next, day, 1);
            await rule.save({ session });
            const occurrence = id + '/' + next.slice(0, 7);
            if (!await DeletedOccurrence.exists({ _id: occurrence }).session(session)) {
                await new Expense({
                    title, category, amount, description, date: next, occurrence,
                }).save({ session });
            }
            return false;
        });
        if (done) return;
    }
}

function start() {
    let busy = false;
    async function tick() {
        if (busy) return;
        busy = true;
        try {
            await Expense.init();
            const due = await Rule.find({ cancelledAt: null, paused: false, next: { $lte: today() } }).select('_id');
            for (const rule of due) {
                try { await processRule(rule._id); }
                catch (err) { console.error('Monthly expense', rule._id, err.message); }
            }
        } catch (err) {
            console.error('Monthly expense scan', err.message);
        } finally { busy = false; }
    }
    void tick();
    setInterval(tick, 60000).unref();
}

module.exports = { Rule, deleteExpense, enable, processRule, start, scheduled, today, change, fromSource };
