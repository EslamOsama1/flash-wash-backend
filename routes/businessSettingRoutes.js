const express = require('express');
const multer = require('multer');

const {
    getBusinessSettings,
    updateBusinessSettings,
    updateBusinessLogo,
    deleteBusinessLogo,
} = require('../controllers/businessSettingController');

const { protect } = require('../middleware/protect');
const { restrictTo } = require('../middleware/restrictTo');

const router = express.Router();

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
// BUSINESS SETTINGS
// =========================

router
    .route('/')
    .get(getBusinessSettings)
    .patch(
        protect,
        restrictTo('admin'),
        updateBusinessSettings
    );

// =========================
// BUSINESS LOGO
// =========================

router
    .route('/logo')
    .patch(
        protect,
        restrictTo('admin'),
        upload.single('image'),
        updateBusinessLogo
    )
    .delete(
        protect,
        restrictTo('admin'),
        deleteBusinessLogo
    );

module.exports = router;