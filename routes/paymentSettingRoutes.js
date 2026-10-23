const express = require('express');

const {
    createPaymentSetting,
    getPaymentSetting,
    updatePaymentSetting,
} = require('../controllers/paymentSettingController');

const { protect } = require('../middleware/protect');
const { restrictTo } = require('../middleware/restrictTo');

const router = express.Router();

// =========================
// PUBLIC
// =========================

router
    .route('/')
    .get(getPaymentSetting);

// =========================
// ADMIN ONLY
// =========================

router
    .route('/')
    .post(
        protect,
        restrictTo('admin'),
        createPaymentSetting
    )
    .patch(
        protect,
        restrictTo('admin'),
        updatePaymentSetting
    );

module.exports = router;