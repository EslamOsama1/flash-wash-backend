const express = require('express');

const {
    getFinancialStats,
} = require('../controllers/financialController');

const { protect } = require('../middleware/protect');
const { restrictTo } = require('../middleware/restrictTo');

const router = express.Router();

router.use(protect);
router.use(restrictTo('admin'));

router.get('/', getFinancialStats);

module.exports = router;