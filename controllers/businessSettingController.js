const BusinessSetting = require('../models/BusinessSetting');
const catchAsync = require('../utils/catchAsync');
const appError = require('../utils/appError');

const {
    uploadBusinessLogo,
    deleteCloudinaryImage,
} = require('../utils/cloudinary');

// =========================
// GET BUSINESS SETTINGS
// =========================

exports.getBusinessSettings = catchAsync(async (req, res, next) => {
    let settings = await BusinessSetting.findOne();

    if (!settings) {
        settings = await BusinessSetting.create({});
    }

    res.status(200).json({
        status: 'success',
        data: {
            settings,
        },
    });
});
// =========================
// UPDATE BUSINESS SETTINGS
// =========================

exports.updateBusinessSettings = catchAsync(async (req, res, next) => {
    const {
        workerCommission,
        cafeCommission,
        openingTime,
        closingTime,
        weeklyDaysOff,
        latitude,
        longitude,
        attendanceRadius,
        customerServiceRadius,
    } = req.body;

    let settings = await BusinessSetting.findOne();

    if (!settings) {
        settings = await BusinessSetting.create({});
    }

    if (workerCommission !== undefined) {
        const value = Number(workerCommission);

        if (!Number.isFinite(value) || value < 0) {
            return next(
                new appError('Worker commission cannot be negative', 400)
            );
        }

        settings.workerCommission = value;
    }

    if (cafeCommission !== undefined) {
        const value = Number(cafeCommission);

        if (!Number.isFinite(value) || value < 0) {
            return next(
                new appError('Cafe commission cannot be negative', 400)
            );
        }

        settings.cafeCommission = value;
    }

    if (openingTime !== undefined) {
        settings.openingTime = openingTime;
    }

    if (closingTime !== undefined) {
        settings.closingTime = closingTime;
    }

    if (weeklyDaysOff !== undefined) {
        if (
            !Array.isArray(weeklyDaysOff) ||
            weeklyDaysOff.some(
                (day) =>
                    !Number.isInteger(day) ||
                    day < 0 ||
                    day > 6
            )
        ) {
            return next(new appError('Invalid weekly days off', 400));
        }

        settings.weeklyDaysOff = weeklyDaysOff;
    }

    const hasLatitude = latitude !== undefined;
    const hasLongitude = longitude !== undefined;

    if (hasLatitude !== hasLongitude) {
        return next(
            new appError('Both latitude and longitude are required', 400)
        );
    }

    if (hasLatitude && hasLongitude) {
        const lat = Number(latitude);
        const lng = Number(longitude);

        if (
            latitude === null ||
            longitude === null ||
            latitude === '' ||
            longitude === '' ||
            !Number.isFinite(lat) ||
            !Number.isFinite(lng) ||
            lat < -90 ||
            lat > 90 ||
            lng < -180 ||
            lng > 180
        ) {
            return next(
                new appError('Invalid latitude or longitude', 400)
            );
        }

        settings.location = {
            latitude: lat,
            longitude: lng,
        };
    }

    if (attendanceRadius !== undefined) {
        const radius = Number(attendanceRadius);

        if (
            attendanceRadius === null ||
            attendanceRadius === '' ||
            !Number.isFinite(radius) ||
            radius < 1
        ) {
            return next(
                new appError(
                    'Attendance radius must be at least 1 meter',
                    400
                )
            );
        }

        settings.attendanceRadius = radius;
    }

    if (customerServiceRadius !== undefined) {
        const radius = Number(customerServiceRadius);

        if (
            customerServiceRadius === null ||
            customerServiceRadius === '' ||
            !Number.isFinite(radius) ||
            radius < 1
        ) {
            return next(
                new appError(
                    'Customer service radius must be at least 1 meter',
                    400
                )
            );
        }

        settings.customerServiceRadius = radius;
    }

    await settings.save();

    res.status(200).json({
        status: 'success',
        data: {
            settings,
        },
    });
});

// =========================
// UPLOAD / REPLACE BUSINESS LOGO
// =========================

exports.updateBusinessLogo = catchAsync(async (req, res, next) => {
    if (!req.file) {
        return next(new appError('Please upload a logo image', 400));
    }

    let settings = await BusinessSetting.findOne();

    if (!settings) {
        settings = await BusinessSetting.create({});
    }

    // Upload first so the old logo remains available if upload fails.
    const uploadedImage = await uploadBusinessLogo(req.file.buffer);

    const oldPublicId = settings.logo?.publicId;

    try {
        settings.logo = {
            url: uploadedImage.secure_url,
            publicId: uploadedImage.public_id,
        };

        await settings.save();
    } catch (error) {
        // Remove the newly uploaded image if saving to MongoDB fails.
        try {
            await deleteCloudinaryImage(uploadedImage.public_id);
        } catch (cleanupError) {
            console.error(
                'Failed to clean up uploaded logo:',
                cleanupError.message
            );
        }

        throw error;
    }

    // Delete the previous logo only after the new one is saved.
    if (oldPublicId && oldPublicId !== uploadedImage.public_id) {
        try {
            await deleteCloudinaryImage(oldPublicId);
        } catch (error) {
            console.error(
                'Failed to delete previous business logo:',
                error.message
            );
        }
    }

    res.status(200).json({
        status: 'success',
        data: {
            settings,
        },
    });
});

// =========================
// DELETE BUSINESS LOGO
// =========================

exports.deleteBusinessLogo = catchAsync(async (req, res, next) => {
    const settings = await BusinessSetting.findOne();

    if (!settings) {
        return next(new appError('Business settings not found', 404));
    }

    const oldPublicId = settings.logo?.publicId;
    const oldUrl = settings.logo?.url;

    if (!oldPublicId && !oldUrl) {
        return next(new appError('Business logo not found', 404));
    }

    // Remove the logo reference from the database.
    settings.logo = {
        url: null,
        publicId: null,
    };

    await settings.save();

    // Delete the old Cloudinary image, if one exists.
    if (oldPublicId) {
        try {
            const result = await deleteCloudinaryImage(oldPublicId);

            if (result?.result === 'not found') {
                console.warn('Business logo not found on Cloudinary');
            }
        } catch (error) {
            // Restore the old reference if Cloudinary deletion fails.
            settings.logo = {
                url: oldUrl,
                publicId: oldPublicId,
            };

            await settings.save();

            return next(
                new appError(
                    'Could not delete the business logo. Please try again.',
                    500
                )
            );
        }
    }

    res.status(200).json({
        status: 'success',
        data: {
            settings,
        },
    });
});