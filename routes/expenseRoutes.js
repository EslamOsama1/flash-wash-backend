const express = require('express');

const {
    createExpense,
    getAllExpenses,
    getExpense,
    updateExpense,
    deleteExpense,
} = require('../controllers/expenseController');

const { protect } = require('../middleware/protect');
const { restrictTo } = require('../middleware/restrictTo');


const router = express.Router();

// All expense routes require admin authentication
router.use(protect);
router.use(restrictTo('admin'));

// Create expense
router.post('/', createExpense);

// Get all expenses
router.get('/', getAllExpenses);

// Get one expense
router.get('/:id', getExpense);

// Update expense
router.patch('/:id', updateExpense);

// Delete expense
router.delete('/:id', deleteExpense);

module.exports = router;