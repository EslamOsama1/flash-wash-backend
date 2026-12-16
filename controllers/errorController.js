const appError = require("../utils/appError");


const sendErrorDev = (err, res) => {
    res.status(err.statusCode).json({
        status: err.status,
        error: err,
        message: err.message,
        stack: err.stack
    })
}


const sendErrorProd = (err, res) => {
    // Trusted error
    if (err.isOperational) {
        res.status(err.statusCode).json({
            status: err.status,
            message: err.message
        });
    }
    // Programming or other unknown error
    else {
        res.status(500).json({
            status: "error",
            message: "Something went very wrong!"
        });
    }
};


module.exports = (err, req, res, next) => {
    if (['TokenExpiredError', 'JsonWebTokenError', 'NotBeforeError'].includes(err.name)) {
        err = new appError('Session expired or invalid. Please sign in again.', 401);
    }
    if (err.code === 11000 && err.keyPattern?.phone) {
        err = new appError('Phone number already in use', 409);
    }
    err.statusCode = err.statusCode || 500;
    err.status = err.status || "error";

    if (process.env.NODE_ENV === "development") {
        sendErrorDev(err, res);

    } else {
        sendErrorProd(err, res)
    }
}