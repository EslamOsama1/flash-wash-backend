const Attendance = require('../models/Attendance');

const requireAttendance = async (req, res, next) => {
    try {
        if (!req.user) {
            return res.status(401).json({
                status: 'fail',
                message: 'You are not logged in.',
            });
        }

        const startOfDay = new Date();
        startOfDay.setHours(0, 0, 0, 0);

        const endOfDay = new Date();
        endOfDay.setHours(23, 59, 59, 999);

        const attendance = await Attendance.findOne({
            worker: req.user.id,
            date: {
                $gte: startOfDay,
                $lte: endOfDay,
            },
            'checkIn.time': {
                $exists: true,
                $ne: null,
            },
            'checkOut.time': {
                $exists: false,
            },
        });


        if (!attendance) {
            return res.status(403).json({
                status: 'fail',
                message:
                    'You must check in before performing work operations.',
            });
        }

        req.attendance = attendance;

        next();
    } catch (error) {
        next(error);
    }
};

module.exports = requireAttendance;