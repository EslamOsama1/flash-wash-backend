const activeWorker = require('../middleware/activeWorker');
const { restrictTo } = require('../middleware/restrictTo');
const express = require('express');

const {
    checkIn,
    checkOut,
    getMyTodayAttendance,
    getAdminTodayAttendance,
    getAdminMonthlyAttendance,
} = require('../controllers/attendanceController');

const { protect } = require('../middleware/protect');

const router = express.Router();

// Worker attendance
router.post('/check-in', protect, activeWorker, checkIn);
router.post('/check-out', protect, activeWorker, checkOut);
router.get('/me', protect, activeWorker, getMyTodayAttendance);
router.get(
    '/admin/today',
    protect,
    restrictTo('admin'),
    getAdminTodayAttendance
);
router.get(
    '/',
    protect,
    restrictTo('admin'),
    getAdminMonthlyAttendance
);

module.exports = router;