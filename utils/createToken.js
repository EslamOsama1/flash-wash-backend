const jwt = require('jsonwebtoken');

const createToken = (id, role, sessionVersion) => {
    return jwt.sign(
        {
            id,
            role,
            ...(role === 'worker' && { sessionVersion }),
        },
        process.env.JWT_SECRET,
        {
            expiresIn: process.env.JWT_EXPIRES_IN || '7d',
        }
    );
};

module.exports = createToken;