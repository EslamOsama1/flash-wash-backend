const express = require('express');

const washOrderController = require('../controllers/washOrderController');

const { protect } = require('../middleware/protect');

const { restrictTo } = require('../middleware/restrictTo');
const requireAttendance = require('../middleware/requireAttendance');

const washOrderRouter = express.Router();



washOrderRouter
    .route('/')
    .post(washOrderController.createWashOrder);

washOrderRouter
    .route('/waiting')
    .get(protect, requireAttendance, washOrderController.getWaitingOrders);

washOrderRouter
    .route('/history')
    .get(
        protect,
        restrictTo('admin', 'operational_manager'),
        washOrderController.getOrderHistory
    );

washOrderRouter
    .route('/:id/start')
    .post(
        protect,
        requireAttendance,
        washOrderController.uploadBeforePhotos,
        washOrderController.startWash
    );

washOrderRouter
    .route('/:id/finish')
    .post(
        protect,
        requireAttendance,
        washOrderController.uploadAfterPhotos,
        washOrderController.finishWash
    );

washOrderRouter
    .route('/:id/payment')
    .post(
        washOrderController.uploadPaymentScreenshot,
        washOrderController.submitPayment
    );

// Admin - Manual Payment Review
washOrderRouter
    .route('/:id/payment/approve')
    .patch(protect, restrictTo('admin', 'operational_manager'), washOrderController.approvePayment);

washOrderRouter
    .route('/:id/payment/reject')
    .patch(protect, restrictTo('admin', 'operational_manager'), washOrderController.rejectPayment);


washOrderRouter.get(
    '/my-active-wash',
    protect,
    requireAttendance,
    washOrderController.getMyActiveWash
);

washOrderRouter
    .route('/:id/cancellation-request')
    .post(washOrderController.requestCancellation);

washOrderRouter
    .route('/:id')
    .get(washOrderController.getWashOrder);

washOrderRouter
    .route('/:id/rating')
    .get(washOrderController.getRatingDetails)
    .post(washOrderController.submitRating);



module.exports = washOrderRouter;
