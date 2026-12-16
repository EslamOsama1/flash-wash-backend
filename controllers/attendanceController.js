const Attendance = require('../models/Attendance');
const workerTransition = require('../utils/workerTransition');
const WashOrder = require('../models/WashOrder');
const Worker = require('../models/Worker');
const catchAsync = require('../utils/catchAsync');
const appError = require('../utils/appError');
const BusinessSetting = require('../models/BusinessSetting');

const isBusinessOpen = (openingTime, closingTime) => {
    const now = new Date();

    const currentTime = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Africa/Cairo',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
    }).format(now);

    // Normal working hours
    if (openingTime < closingTime) {
        return (
            currentTime >= openingTime &&
            currentTime < closingTime
        );
    }

    // Overnight working hours
    return (
        currentTime >= openingTime ||
        currentTime < closingTime
    );
};

const isTodayDayOff = (weeklyDaysOff = []) => {
    const now = new Date();

    const cairoWeekday = new Intl.DateTimeFormat('en-US', {
        timeZone: 'Africa/Cairo',
        weekday: 'long',
    }).format(now);

    const weekdayMap = {
        Sunday: 0,
        Monday: 1,
        Tuesday: 2,
        Wednesday: 3,
        Thursday: 4,
        Friday: 5,
        Saturday: 6,
    };

    const todayIndex = weekdayMap[cairoWeekday];

    return weeklyDaysOff.includes(todayIndex);
};

/* Temporarily disabled: attendance location validation.
const getDistanceInMeters = (
    latitude1,
    longitude1,
    latitude2,
    longitude2
) => {
    const earthRadius = 6371000;

    const lat1 = (latitude1 * Math.PI) / 180;
    const lat2 = (latitude2 * Math.PI) / 180;

    const deltaLat =
        ((latitude2 - latitude1) * Math.PI) / 180;

    const deltaLng =
        ((longitude2 - longitude1) * Math.PI) / 180;

    const a =
        Math.sin(deltaLat / 2) *
        Math.sin(deltaLat / 2) +
        Math.cos(lat1) *
        Math.cos(lat2) *
        Math.sin(deltaLng / 2) *
        Math.sin(deltaLng / 2);

    const c =
        2 * Math.atan2(
            Math.sqrt(a),
            Math.sqrt(1 - a)
        );

    return earthRadius * c;
};

const validateAttendanceLocation = (
    latitude,
    longitude,
    businessSettings
) => {
    if (typeof latitude === 'string' && latitude.trim()) latitude = Number(latitude);
    if (typeof longitude === 'string' && longitude.trim()) longitude = Number(longitude);
    if (!Number.isFinite(latitude) || Math.abs(latitude) > 90 ||
        !Number.isFinite(longitude) || Math.abs(longitude) > 180) {
        throw new appError('Invalid location. Enable precise location and try again.', 400);
    }
    const location = businessSettings.location;

    if (
        !location ||
        !Number.isFinite(location.latitude) ||
        !Number.isFinite(location.longitude)
    ) {
        throw new appError(
            'Car wash location has not been configured by Admin',
            500
        );
    }

    const distance = getDistanceInMeters(
        latitude,
        longitude,
        location.latitude,
        location.longitude
    );

    if (!(distance <= businessSettings.attendanceRadius)) {
        // Round up only for display so a near miss never looks inside the radius.
        throw new appError(
            `Outside the attendance area. Distance: ${Math.ceil(distance * 10) / 10} m. Allowed: ${businessSettings.attendanceRadius} m.`,
            400
        );
    }
};

*/

exports.checkIn = catchAsync(async (req, res, next) => {
    const workerId = req.user.id;

    // Check business working hours
    const businessSettings = await BusinessSetting.findOne();

    if (!businessSettings) {
        return next(
            new appError(
                'Business settings not found',
                500
            )
        );
    }

    // Check weekly day off
    const weeklyDaysOff = businessSettings.weeklyDaysOff || [];

    if (isTodayDayOff(weeklyDaysOff)) {
        return next(
            new appError(
                'Today is a day off. Attendance check-in is not available today.',
                400
            )
        );
    }

    // Check business working hours
    if (
        !isBusinessOpen(
            businessSettings.openingTime,
            businessSettings.closingTime
        )
    ) {
        return next(
            new appError(
                `The car wash is currently closed. Working hours are from ${businessSettings.openingTime} to ${businessSettings.closingTime}.`,
                400
            )
        );
    }

    // Check if worker already checked in today
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);

    const endOfDay = new Date();
    endOfDay.setHours(23, 59, 59, 999);

    const existingAttendance = await Attendance.findOne({
        worker: workerId,
        date: {
            $gte: startOfDay,
            $lte: endOfDay,
        },
    });

    if (existingAttendance?.checkIn?.time) {
        return next(
            new appError(
                'You have already checked in today.',
                400
            )
        );
    }

    /* Temporarily disabled: attendance location.
    const { latitude, longitude } = req.body ?? {};
    if (latitude === undefined || longitude === undefined) {
        return next(new appError('Location is required to check in.', 400));
    }
    validateAttendanceLocation(latitude, longitude, businessSettings);
    */

    const attendance = await Attendance.create({
        worker: workerId,
        date: new Date(),

        checkIn: {
            time: new Date(),
            // latitude: Number(latitude), longitude: Number(longitude),
        },
    });

    res.status(201).json({
        status: 'success',
        message: 'Check-in recorded successfully.',
        data: {
            attendance,
        },
    });
});

const ensureNoActiveWash = async workerId => {
    if (await WashOrder.exists({ worker: workerId, status: 'washing' })) {
        throw new appError('يجب إنهاء عمليات الغسيل الجارية أولاً', 409);
    }
};

exports.checkOut = catchAsync(async (req, res, next) => {
    const workerId = req.user.id;

    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);

    const endOfDay = new Date();
    endOfDay.setHours(23, 59, 59, 999);

    const attendance = await Attendance.findOne({
        worker: workerId,
        date: {
            $gte: startOfDay,
            $lte: endOfDay,
        },
    });

    if (!attendance) {
        return next(
            new appError(
                'You must check in before checking out.',
                400
            )
        );
    }

    if (attendance.checkOut?.time) {
        return next(
            new appError(
                'You have already checked out today.',
                400
            )
        );
    }

    await ensureNoActiveWash(workerId);
    /* Temporarily disabled: attendance location.
    const { latitude, longitude } = req.body ?? {};
    if (latitude === undefined || longitude === undefined) {
        return next(new appError('Location is required to check out.', 400));
    }
    const businessSettings = await BusinessSetting.findOne();
    if (!businessSettings) {
        return next(new appError('Car wash location has not been configured by Admin', 500));
    }
    validateAttendanceLocation(latitude, longitude, businessSettings);
    */

    await workerTransition(workerId, async () => {
        await ensureNoActiveWash(workerId);
        attendance.checkOut = {
            time: new Date(),
            // latitude: Number(latitude), longitude: Number(longitude),
        };
        await attendance.save();
    });

    res.status(200).json({
        status: 'success',
        message: 'Check-out recorded successfully.',
        data: {
            attendance,
        },
    });
});

exports.getMyTodayAttendance = catchAsync(
    async (req, res, next) => {
        const workerId = req.user.id;

        const startOfDay = new Date();
        startOfDay.setHours(0, 0, 0, 0);

        const endOfDay = new Date();
        endOfDay.setHours(23, 59, 59, 999);

        const attendance = await Attendance.findOne({
            worker: workerId,
            date: {
                $gte: startOfDay,
                $lte: endOfDay,
            },
        });

        res.status(200).json({
            status: 'success',
            data: {
                attendance,
            },
        });
    }
);


exports.getAdminTodayAttendance = catchAsync(
    async (req, res, next) => {
        const startOfDay = new Date();
        startOfDay.setHours(0, 0, 0, 0);

        const endOfDay = new Date();
        endOfDay.setHours(23, 59, 59, 999);

        const attendance = await Attendance.find({
            date: {
                $gte: startOfDay,
                $lte: endOfDay,
            },
        })
            .populate('worker', 'name phone')
            .sort({ 'checkIn.time': 1 });

        res.status(200).json({
            status: 'success',
            data: {
                attendance,
            },
        });
    }
);


exports.getAdminMonthlyAttendance = catchAsync(
    async (req, res, next) => {
        const { month } = req.query;

        if (!month) {
            return next(
                new appError(
                    'Month is required. Format: YYYY-MM',
                    400
                )
            );
        }

        // Validate YYYY-MM
        if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
            return next(
                new appError(
                    'Invalid month format. Use YYYY-MM',
                    400
                )
            );
        }

        const [year, monthNumber] = month
            .split('-')
            .map(Number);

        const startDate = new Date(
            year,
            monthNumber - 1,
            1,
            0,
            0,
            0,
            0
        );

        const endDate = new Date(
            year,
            monthNumber,
            1,
            0,
            0,
            0,
            0
        );

        // =========================
        // Business Settings
        // =========================

        const businessSettings =
            await BusinessSetting.findOne();

        if (!businessSettings) {
            return next(
                new appError(
                    'Business settings not found',
                    500
                )
            );
        }

        const weeklyDaysOff =
            businessSettings.weeklyDaysOff || [];

        // =========================
        // Calculate Working Days
        // =========================

        let workingDays = 0;

        const currentDate = new Date(startDate);

        while (currentDate < endDate) {
            const dayOfWeek = currentDate.getDay();

            if (!weeklyDaysOff.includes(dayOfWeek)) {
                workingDays++;
            }

            currentDate.setDate(
                currentDate.getDate() + 1
            );
        }

        // =========================
        // Get Workers
        // =========================

        const workers = await Worker.find({
            isActive: { $ne: false },
        }).select('name phone');

        // =========================
        // Get Attendance
        // =========================

        const attendance = await Attendance.find({
            date: {
                $gte: startDate,
                $lt: endDate,
            },
        })
            .populate('worker', 'name phone')
            .sort({
                date: 1,
                'checkIn.time': 1,
            });

        // =========================
        // Get Completed Wash Orders
        // =========================

        const completedOrders = await WashOrder.find({
            status: 'completed',
            completedAt: {
                $gte: startDate,
                $lt: endDate,
            },
            worker: {
                $ne: null,
            },
        })
            .select('worker completedAt workerCommission')
            .lean();

        // =========================
        // Build Monthly Summary
        // =========================

        const monthlySummary = workers.map(
            (worker) => {
                const workerAttendance =
                    attendance.filter(
                        (record) =>
                            record.worker &&
                            record.worker._id.toString() ===
                            worker._id.toString()
                    );

                const workerOrders = completedOrders.filter((order) => {
                    const orderWorkerId =
                        order.worker?._id ||
                        order.worker;

                    return (
                        orderWorkerId &&
                        String(orderWorkerId) ===
                        String(worker._id)
                    );
                });

                const presentDays =
                    workerAttendance.filter(
                        (record) =>
                            record.checkIn?.time
                    ).length;

                const absentDays = Math.max(
                    workingDays - presentDays,
                    0
                );

                // =========================
                // Late Calculation
                // =========================

                let lateDays = 0;
                let lateMinutes = 0;

                workerAttendance.forEach((record) => {
                    if (!record.checkIn?.time) {
                        return;
                    }

                    const checkIn = new Date(
                        record.checkIn.time
                    );

                    const [openingHour, openingMinute] =
                        businessSettings.openingTime
                            .split(':')
                            .map(Number);

                    const openingDate = new Date(checkIn);

                    openingDate.setHours(
                        openingHour,
                        openingMinute,
                        0,
                        0
                    );

                    const isOvernight =
                        businessSettings.openingTime >
                        businessSettings.closingTime;

                    const [closingHour] =
                        businessSettings.closingTime
                            .split(':')
                            .map(Number);

                    if (
                        isOvernight &&
                        checkIn.getHours() < closingHour
                    ) {
                        openingDate.setDate(
                            openingDate.getDate() - 1
                        );
                    }

                    const difference = Math.floor(
                        (checkIn - openingDate) / 60000
                    );

                    if (difference > 0) {
                        lateDays++;
                        lateMinutes += difference;
                    }
                });

                // =========================
                // Worked Time
                // =========================

                let workedMinutes = 0;

                workerAttendance.forEach((record) => {
                    if (
                        record.checkIn?.time &&
                        record.checkOut?.time
                    ) {
                        const checkIn = new Date(
                            record.checkIn.time
                        );

                        const checkOut = new Date(
                            record.checkOut.time
                        );

                        const minutes = Math.floor(
                            (checkOut - checkIn) / 60000
                        );

                        if (minutes > 0) {
                            workedMinutes += minutes;
                        }
                    }
                });
                // =========================
                // Cars Washed
                // =========================

                const carsWashed =
                    workerOrders.length;

                // Use the commission saved
                // on each completed order
                const workerCommission =
                    workerOrders.reduce(
                        (total, order) =>
                            total +
                            Number(
                                order.workerCommission ||
                                0
                            ),
                        0
                    );

                // =========================
                // Attendance Rate
                // =========================

                const attendanceRate =
                    workingDays > 0
                        ? Number(
                            (
                                (presentDays /
                                    workingDays) *
                                100
                            ).toFixed(2)
                        )
                        : 0;

                return {
                    worker: {
                        _id: worker._id,
                        name: worker.name,
                        phone: worker.phone,
                    },

                    workingDays,

                    presentDays,

                    absentDays,

                    lateDays,

                    lateMinutes,

                    workedMinutes,

                    attendanceRate,

                    carsWashed,

                    workerCommission,
                };
            }
        );

        res.status(200).json({
            status: 'success',

            data: {
                month,

                workingDays,

                weeklyDaysOff,

                attendance,

                monthlySummary,
            },
        });
    }
);
