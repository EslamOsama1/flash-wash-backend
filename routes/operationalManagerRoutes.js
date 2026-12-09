const express = require('express');

const { protect } = require('../middleware/protect');
const { restrictTo } = require('../middleware/restrictTo');

const operationalManagerController = require('../controllers/operationalManagerController');

const operationalManagerRouter = express.Router();

// Dashboard: Admin and Operational Manager
operationalManagerRouter
    .route('/dashboard')
    .get(
        protect,
        restrictTo('admin', 'operational_manager'),
        operationalManagerController.getDashboard
    );

operationalManagerRouter.patch(
    '/orders/:id/cancellation-request/approve',
    protect,
    restrictTo('admin', 'operational_manager'),
    operationalManagerController.approveCancellation
);

// All remaining routes: Operational Manager only
operationalManagerRouter.use(protect);
operationalManagerRouter.use(
    restrictTo('operational_manager')
);

operationalManagerRouter
    .route('/orders/:id/confirm-payment')
    .patch(operationalManagerController.confirmPayment);

operationalManagerRouter
    .route('/orders/:id/cancel')
    .patch(operationalManagerController.cancelOrder);

operationalManagerRouter
    .route('/orders/:id/remove')
    .patch(operationalManagerController.removePendingOrder);

module.exports = operationalManagerRouter;
