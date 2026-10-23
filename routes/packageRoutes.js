const express = require('express');

const packageController = require('../controllers/packageController');

const { protect } = require('../middleware/protect');
const { restrictTo } = require('../middleware/restrictTo');

const multer = require('multer');

const packageRouter = express.Router();

// =========================
// MULTER CONFIGURATION
// =========================

const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
        fileSize: 5 * 1024 * 1024, // 5 MB
    },
    fileFilter: (req, file, cb) => {
        if (file.mimetype.startsWith('image/')) {
            cb(null, true);
        } else {
            cb(new Error('Only image files are allowed!'), false);
        }
    },
});

// =========================
// PUBLIC
// =========================

packageRouter
    .route('/')
    .get(packageController.getAllPackages);

// =========================
// ADMIN ONLY
// =========================

// Create package
packageRouter
    .route('/')
    .post(
        protect,
        restrictTo('admin'),
        upload.single('image'),
        packageController.createPackage
    );

// Update package data
packageRouter
    .route('/:id')
    .patch(
        protect,
        restrictTo('admin'),
        packageController.updatePackage
    )
    .delete(
        protect,
        restrictTo('admin'),
        packageController.deletePackage
    );

// Upload or replace package image
packageRouter
    .route('/:id/image')
    .patch(
        protect,
        restrictTo('admin'),
        upload.single('image'),
        packageController.updatePackageImage
    )
    .delete(
        protect,
        restrictTo('admin'),
        packageController.deletePackageImage
    );

// Admin packages list
packageRouter
    .route('/admin')
    .get(
        protect,
        restrictTo('admin'),
        packageController.getAllPackagesAdmin
    );

module.exports = packageRouter;