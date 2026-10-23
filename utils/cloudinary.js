const { v2: cloudinary } = require('cloudinary');

cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
});

// Reusable upload function
const uploadToCloudinary = (buffer, folder) => {
    return new Promise((resolve, reject) => {
        cloudinary.uploader.upload_stream(
            {
                folder,
                resource_type: 'image',
            },
            (error, result) => {
                if (error) {
                    reject(error);
                } else {
                    resolve(result);
                }
            }
        ).end(buffer);
    });
};

// Payment screenshots
const uploadPaymentImage = (buffer) => {
    return uploadToCloudinary(buffer, 'wash-car/payments');
};

// Before wash photos
const uploadBeforeWashImage = (buffer) => {
    return uploadToCloudinary(buffer, 'wash-car/before-wash');
};

// After wash photos
const uploadAfterWashImage = (buffer) => {
    return uploadToCloudinary(buffer, 'wash-car/after-wash');
};

// Package images
const uploadPackageImage = (buffer) => {
    return uploadToCloudinary(buffer, 'wash-car/packages');
};

// Business logo
const uploadBusinessLogo = (buffer) => {
    return uploadToCloudinary(buffer, 'wash-car/business/logo');
};

// Delete image from Cloudinary
const deleteCloudinaryImage = async (publicId) => {
    if (!publicId) return null;

    return cloudinary.uploader.destroy(publicId, {
        resource_type: 'image',
    });
};

// Keep the old function for backward compatibility
const uploadImage = uploadPaymentImage;

module.exports = {
    cloudinary,
    uploadImage,
    uploadPaymentImage,
    uploadBeforeWashImage,
    uploadAfterWashImage,
    uploadPackageImage,
    uploadBusinessLogo,
    deleteCloudinaryImage,
};