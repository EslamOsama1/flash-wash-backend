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
router.post('/check-in', protect, checkIn);
router.post('/check-out', protect, checkOut);
router.get('/me', protect, getMyTodayAttendance);
router.get(
    '/admin/today',
    protect,
    getAdminTodayAttendance
);
router.get(
    '/',
    protect,
    getAdminMonthlyAttendance
);

module.exports = router;