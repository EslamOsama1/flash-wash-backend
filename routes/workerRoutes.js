const express = require('express');
const workerController = require('../controllers/workerController');
const { protect } = require('../middleware/protect');
const { restrictTo } = require('../middleware/restrictTo');

const workerRouter = express.Router();

// =========================
// PUBLIC
// =========================

workerRouter
    .route('/login')
    .post(workerController.loginWorker);


// =========================
// PROTECTED
// =========================

workerRouter.use(protect);


// =========================
// ADMIN ONLY
// =========================

workerRouter
    .route('/')
    .get(
        restrictTo('admin'),
        workerController.getWorkers
    )
    .post(
        restrictTo('admin'),
        workerController.createWorker
    );

workerRouter
    .route('/:id')
    .get(
        restrictTo('admin'),
        workerController.getWorker
    )
    .patch(
        restrictTo('admin'),
        workerController.updateWorker
    )
    .delete(
        restrictTo('admin'),
        workerController.deleteWorker
    );

module.exports = workerRouter;