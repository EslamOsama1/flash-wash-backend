const express = require('express');

const {
    getQualityStats,
} = require('../controllers/qualityController');

const { protect } = require('../middleware/protect');
const { restrictTo } = require('../middleware/restrictTo');


const router = express.Router();

router.use(protect);
router.use(restrictTo('admin'));

router.get('/', getQualityStats);

module.exports = router;