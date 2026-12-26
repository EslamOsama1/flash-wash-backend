const Package = require('../models/Package');
const catchAsync = require('../utils/catchAsync');
const appError = require('../utils/appError');

const {
    uploadPackageImage,
    deleteCloudinaryImage,
} = require('../utils/cloudinary');

function normalizeCommissions(data) {
    for (const field of ['workerCommission', 'cafeCommission']) {
        const value = data[field];
        if (value !== undefined) {
            const numeric = typeof value === 'number' ||
                (typeof value === 'string' && /^(?:\d+\.?\d*|\.\d+)$/.test(value.trim()));
            const amount = numeric ? Number(value) : NaN;
            if (!Number.isFinite(amount) || amount < 0 ||
                amount !== Number(amount.toFixed(2))) {
                throw new appError(field + ' must be a non-negative amount with at most two decimal places', 400);
            }
            data[field] = amount;
        }
    }
}

// =========================
// CREATE PACKAGE
// =========================

exports.createPackage = catchAsync(async (req, res, next) => {
    const packagePayload = { ...req.body };

    normalizeCommissions(packagePayload);

    // Upload package image if provided
    if (req.file) {
        const uploadedImage = await uploadPackageImage(req.file.buffer);

        packagePayload.image = {
            url: uploadedImage.secure_url,
            publicId: uploadedImage.public_id,
        };
    }

    const packageData = await Package.create(packagePayload);

    res.status(201).json({
        status: 'success',
        data: {
            package: packageData,
        },
    });
});

// =========================
// GET ACTIVE PACKAGES
// =========================

exports.getAllPackages = catchAsync(async (req, res, next) => {
    const packages = await Package.find({ isActive: true });

    res.status(200).json({
        status: 'success',
        results: packages.length,
        data: {
            packages,
        },
    });
});

// =========================
// UPDATE PACKAGE DATA
// =========================

exports.updatePackage = catchAsync(async (req, res, next) => {
    // Prevent changing the image through this endpoint.
    // Use the dedicated image endpoint instead.
    const { image, ...updateData } = req.body;

    normalizeCommissions(updateData);

    const updatedPackage = await Package.findByIdAndUpdate(
        req.params.id,
        { $set: updateData },
        {
            new: true,
            runValidators: true,
        }
    );

    if (!updatedPackage) {
        return next(new appError('Package not found', 404));
    }

    res.status(200).json({
        status: 'success',
        data: {
            package: updatedPackage,
        },
    });
});

// =========================
// UPDATE PACKAGE IMAGE
// =========================

exports.updatePackageImage = catchAsync(async (req, res, next) => {
    if (!req.file) {
        return next(new appError('Please upload an image', 400));
    }

    const packageData = await Package.findById(req.params.id);

    if (!packageData) {
        return next(new appError('Package not found', 404));
    }

    // Upload the new image first.
    const uploadedImage = await uploadPackageImage(req.file.buffer);

    const oldPublicId = packageData.image?.publicId;

    try {
        packageData.image = {
            url: uploadedImage.secure_url,
            publicId: uploadedImage.public_id,
        };

        await packageData.save();
    } catch (error) {
        // Roll back the newly uploaded image if database save fails.
        try {
            await deleteCloudinaryImage(uploadedImage.public_id);
        } catch (cleanupError) {
            console.error(
                'Failed to clean up the newly uploaded package image:',
                cleanupError.message
            );
        }

        throw error;
    }

    // Delete the old image only after the database save succeeds.
    if (oldPublicId && oldPublicId !== uploadedImage.public_id) {
        try {
            await deleteCloudinaryImage(oldPublicId);
        } catch (error) {
            // The new image is already saved, so don't fail the request.
            console.error(
                'Failed to delete the old package image:',
                error.message
            );
        }
    }

    res.status(200).json({
        status: 'success',
        data: {
            package: packageData,
        },
    });
});

// =========================
// DELETE PACKAGE IMAGE
// =========================

exports.deletePackageImage = catchAsync(async (req, res, next) => {
    const packageData = await Package.findById(req.params.id);

    if (!packageData) {
        return next(new appError('Package not found', 404));
    }

    const oldPublicId = packageData.image?.publicId;

    if (!oldPublicId && !packageData.image?.url) {
        return next(new appError('Package has no image', 404));
    }

    // Save the previous image in case Cloudinary deletion fails.
    const previousImage = packageData.image?.toObject
        ? packageData.image.toObject()
        : packageData.image;

    // Remove image data from MongoDB.
    packageData.image = {
        url: null,
        publicId: null,
    };

    await packageData.save();

    // Delete the Cloudinary image after saving the database change.
    if (oldPublicId) {
        try {
            const result = await deleteCloudinaryImage(oldPublicId);

            if (result && result.result === 'not found') {
                console.warn(
                    'Package image was not found on Cloudinary:',
                    oldPublicId
                );
            }
        } catch (error) {
            // Restore the previous reference if deletion fails.
            packageData.image = previousImage;
            await packageData.save();

            return next(
                new appError(
                    'Could not delete the package image. Please try again.',
                    500
                )
            );
        }
    }

    res.status(200).json({
        status: 'success',
        data: {
            package: packageData,
        },
    });
});

// =========================
// DEACTIVATE PACKAGE
// =========================

exports.deletePackage = catchAsync(async (req, res, next) => {
    const packageData = await Package.findByIdAndUpdate(
        req.params.id,
        { isActive: false },
        {
            new: true,
            runValidators: true,
        }
    );

    if (!packageData) {
        return next(new appError('Package not found', 404));
    }

    res.status(200).json({
        status: 'success',
        data: {
            package: packageData,
        },
    });
});

// =========================
// ADMIN: GET ALL PACKAGES
// =========================

exports.getAllPackagesAdmin = catchAsync(async (req, res, next) => {
    const packages = await Package.find();

    res.status(200).json({
        status: 'success',
        results: packages.length,
        data: {
            packages,
        },
    });
});