const jwt = require('jsonwebtoken');
const catchAsync = require('../utils/catchAsync');
const appError = require('../utils/appError');

exports.protect = catchAsync(async (req, res, next) => {
    let token;

    if (
        req.headers.authorization &&
        req.headers.authorization.startsWith('Bearer ')
    ) {
        token = req.headers.authorization.split(' ')[1];
    }

    if (!token) {
        return next(
            new appError(
                'You are not logged in. Please log in to get access.',
                401
            )
        );
    }

    const decoded = jwt.verify(
        token,
        process.env.JWT_SECRET
    );

    req.user = {
        id: decoded.id,
        role: decoded.role,
        sessionVersion: decoded.sessionVersion ?? 0,
    };

    next();
});