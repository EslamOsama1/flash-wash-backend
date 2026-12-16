const jwt = require('jsonwebtoken');
const { lookupPhone } = require('../utils/workerPhone');
const Worker = require('../models/Worker');
const catchAsync = require('../utils/catchAsync');
const appError = require('../utils/appError');
const createToken = require('../utils/createToken');

// ================= CREATE WORKER =================

exports.createWorker = catchAsync(async (req, res, next) => {
    const {
        name,
        phone,
        password,
    } = req.body;

    if (!name || !phone || !password) {
        return next(
            new appError(
                'Name, phone and password are required',
                400
            )
        );
    }

    const worker = await Worker.create({
        name,
        phone: await lookupPhone(phone),
        password,
    });

    worker.password = undefined;
    res.status(201).json({
        status: 'success',
        data: {
            worker,
        },
    });
});


// ================= GET ALL WORKERS =================

exports.getWorkers = catchAsync(async (req, res, next) => {
    const workers = await Worker.find().sort({
        createdAt: -1,
    });

    res.status(200).json({
        status: 'success',
        results: workers.length,
        data: {
            workers,
        },
    });
});


// ================= GET ONE WORKER =================

exports.getWorker = catchAsync(async (req, res, next) => {
    const worker = await Worker.findById(req.params.id);

    if (!worker) {
        return next(
            new appError('Worker not found', 404)
        );
    }

    res.status(200).json({
        status: 'success',
        data: {
            worker,
        },
    });
});


// ================= UPDATE WORKER =================

exports.updateWorker = catchAsync(async (req, res, next) => {
    const {
        name,
        phone,
        password,
        isActive,
    } = req.body;

    const worker = await Worker.findById(
        req.params.id
    ).select('+password');

    if (!worker) {
        return next(
            new appError('Worker not found', 404)
        );
    }

    if (name !== undefined) {
        worker.name = name;
    }

    if (phone !== undefined && phone !== worker.phone) {
        worker.phone = await lookupPhone(phone, { exclude: worker._id });
    }

    if (password !== undefined && password !== '') {
        worker.password = password;
    }

    if (isActive !== undefined) {
        worker.isActive = isActive;
    }

    if (worker.isModified('password') || worker.isModified('isActive')) {
        worker.$inc('sessionVersion', 1);
    }
    await worker.save();

    worker.password = undefined;
    worker.sessionVersion = undefined;

    res.status(200).json({
        status: 'success',
        data: {
            worker,
        },
    });
});


// ================= DELETE WORKER =================

exports.deleteWorker = catchAsync(async (req, res, next) => {
    const worker = await Worker.findByIdAndDelete(
        req.params.id
    );

    if (!worker) {
        return next(
            new appError('Worker not found', 404)
        );
    }

    res.status(204).json({
        status: 'success',
        data: null,
    });
});


// ================= LOGIN WORKER =================

exports.loginWorker = catchAsync(async (req, res, next) => {
    const {
        phone,
        password,
    } = req.body;

    if (typeof phone !== 'string' || !phone.trim() || typeof password !== 'string' || !password) {
        return next(
            new appError(
                'Phone and password are required',
                400
            )
        );
    }

    const worker = await lookupPhone(phone, { login: true });

    if (!worker) {
        return next(
            new appError(
                'Invalid phone or password',
                401
            )
        );
    }

    if (!worker.isActive) {
        return next(
            new appError(
                'This worker account is inactive',
                403
            )
        );
    }

    const isCorrectPassword =
        await worker.correctPassword(
            password,
            worker.password
        );

    if (!isCorrectPassword) {
        return next(
            new appError(
                'Invalid phone or password',
                401
            )
        );
    }

    const token = createToken(worker._id, 'worker', worker.sessionVersion ?? 0);
    worker.sessionVersion = undefined;
    worker.password = undefined;

    res.status(200).json({
        status: 'success',
        message: 'Worker logged in successfully',
        token,
        expiresAt: jwt.decode(token).exp,
        data: {
            worker,
        },
    });
});