const express = require('express');

const adminController = require('../controllers/adminController');

const { protect } = require('../middleware/protect');

const { restrictTo } = require('../middleware/restrictTo');

const adminRouter = express.Router();

// ================= PUBLIC =================

// Login
adminRouter
    .route('/login')
    .post(adminController.loginAdmin);

// Create first Admin
adminRouter
    .route('/')
    .post(adminController.createAdmin);


// ================= PROTECTED =================

adminRouter.use(protect);
adminRouter.use(restrictTo('admin'));


// ================= ADMIN ACCOUNT =================

// Get current Admin
adminRouter.get(
    '/me',
    adminController.getCurrentAdmin
);

// Update current Admin
adminRouter.patch(
    '/me',
    adminController.updateCurrentAdmin
);


// ================= OPERATIONAL MANAGER =================

// Get Operational Manager
adminRouter.get(
    '/operational-manager',
    adminController.getOperationalManager
);

// Create Operational Manager
adminRouter.post(
    '/operational-manager',
    adminController.createOperationalManager
);

// Update Operational Manager
adminRouter.patch(
    '/operational-manager/:id',
    adminController.updateOperationalManager
);


// ================= ADMIN BY ID =================

// Update Admin by ID
adminRouter
    .route('/:id')
    .patch(adminController.updateAdmin);


module.exports = adminRouter;