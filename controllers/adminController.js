const Admin = require('../models/Admin');
const catchAsync = require('../utils/catchAsync');
const appError = require('../utils/appError');
const createToken = require('../utils/createToken');

// ================= CREATE ADMIN =================

exports.createAdmin = catchAsync(async (req, res, next) => {
    const { username, password } = req.body;

    if (!username || !password) {
        return next(
            new appError(
                'Username and password are required',
                400
            )
        );
    }

    const existingAdmin = await Admin.findOne({ username });

    if (existingAdmin) {
        return next(
            new appError(
                'This username already exists',
                400
            )
        );
    }

    const admin = await Admin.create({
        username,
        password,
    });
    admin.password = undefined;

    res.status(201).json({
        status: 'success',
        message: 'Admin created successfully',
        data: {
            admin,
        },
    });
});


// ================= LOGIN ADMIN =================

exports.loginAdmin = catchAsync(async (req, res, next) => {
    const { username, password } = req.body;

    if (!username || !password) {
        return next(
            new appError(
                'Username and password are required',
                400
            )
        );
    }

    const admin = await Admin.findOne({ username })
        .select('+password');

    if (!admin) {
        return next(
            new appError(
                'Invalid username or password',
                401
            )
        );
    }

    const isCorrectPassword =
        await admin.correctPassword(
            password,
            admin.password
        );

    if (!isCorrectPassword) {
        return next(
            new appError(
                'Invalid username or password',
                401
            )
        );
    }

    const token = createToken(
        admin._id,
        admin.role
    );

    admin.password = undefined;

    res.status(200).json({
        status: 'success',
        message: 'Login successful',
        token,
        data: {
            admin,
        },
    });
});
// ================= UPDATE ADMIN =================

exports.updateAdmin = catchAsync(async (req, res, next) => {
    const { username, password } = req.body;

    const admin = await Admin.findById(req.params.id)
        .select('+password');

    if (!admin) {
        return next(
            new appError('Admin not found', 404)
        );
    }

    if (username && username !== admin.username) {
        const existingAdmin = await Admin.findOne({
            username,
            _id: { $ne: admin._id },
        });

        if (existingAdmin) {
            return next(
                new appError(
                    'This username already exists',
                    400
                )
            );
        }

        admin.username = username;
    }

    if (password) {
        admin.password = password;
    }

    await admin.save();

    admin.password = undefined;

    res.status(200).json({
        status: 'success',
        message: 'Admin updated successfully',
        data: {
            admin,
        },
    });
});

// GET CURRENT ADMIN
exports.getCurrentAdmin = catchAsync(async (req, res, next) => {
    const admin = await Admin.findById(req.user.id);

    if (!admin) {
        return next(new appError('Admin not found', 404));
    }

    res.status(200).json({
        status: 'success',
        data: {
            admin,
        },
    });
});



// CREATE OPERATIONAL MANAGER
exports.createOperationalManager = catchAsync(
    async (req, res, next) => {
        const { username, password } = req.body;

        if (!username || !password) {
            return next(
                new appError(
                    'Username and password are required',
                    400
                )
            );
        }

        if (password.length < 6) {
            return next(
                new appError(
                    'Password must be at least 6 characters',
                    400
                )
            );
        }

        const existingManager = await Admin.findOne({
            role: 'operational_manager',
        });

        if (existingManager) {
            return next(
                new appError(
                    'Operational Manager already exists',
                    400
                )
            );
        }

        const existingUsername = await Admin.findOne({
            username,
        });

        if (existingUsername) {
            return next(
                new appError(
                    'Username already exists',
                    400
                )
            );
        }

        const operationalManager = await Admin.create({
            username,
            password,
            role: 'operational_manager',
        });

        operationalManager.password = undefined;

        res.status(201).json({
            status: 'success',
            message:
                'Operational Manager created successfully',
            data: {
                operationalManager,
            },
        });
    }
);

// UPDATE CURRENT ADMIN
exports.updateCurrentAdmin = catchAsync(async (req, res, next) => {
    const { username, password } = req.body;

    const admin = await Admin.findById(req.user.id).select('+password');

    if (!admin) {
        return next(new appError('Admin not found', 404));
    }

    if (username && username !== admin.username) {
        const existingAdmin = await Admin.findOne({
            username,
            _id: { $ne: admin._id },
        });

        if (existingAdmin) {
            return next(
                new appError('Username already exists', 400)
            );
        }

        admin.username = username;
    }

    if (password) {
        admin.password = password;
    }

    await admin.save();

    admin.password = undefined;

    res.status(200).json({
        status: 'success',
        message: 'Admin account updated successfully',
        data: {
            admin,
        },
    });
});

// GET OPERATIONAL MANAGER
exports.getOperationalManager = catchAsync(
    async (req, res, next) => {
        const operationalManager = await Admin.findOne({
            role: 'operational_manager',
        });

        res.status(200).json({
            status: 'success',
            data: {
                operationalManager,
            },
        });
    }
);

// UPDATE OPERATIONAL MANAGER
exports.updateOperationalManager = catchAsync(
    async (req, res, next) => {
        const { username, password } = req.body;

        const operationalManager = await Admin.findOne({
            _id: req.params.id,
            role: 'operational_manager',
        }).select('+password');

        if (!operationalManager) {
            return next(
                new appError(
                    'Operational Manager not found',
                    404
                )
            );
        }

        if (
            username &&
            username !== operationalManager.username
        ) {
            const existingUsername = await Admin.findOne({
                username,
                _id: {
                    $ne: operationalManager._id,
                },
            });

            if (existingUsername) {
                return next(
                    new appError(
                        'Username already exists',
                        400
                    )
                );
            }

            operationalManager.username = username;
        }

        if (password) {
            if (password.length < 6) {
                return next(
                    new appError(
                        'Password must be at least 6 characters',
                        400
                    )
                );
            }

            operationalManager.password = password;
        }

        await operationalManager.save();

        operationalManager.password = undefined;

        res.status(200).json({
            status: 'success',
            message:
                'Operational Manager updated successfully',
            data: {
                operationalManager,
            },
        });
    }
);