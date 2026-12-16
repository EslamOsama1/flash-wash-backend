const Worker = require('../models/Worker');
const AppError = require('./appError');

function normalizePhone(value) {
    if (typeof value !== 'string') return null;
    const phone = value.trim()
        .replace(/[\u0660-\u0669\u06f0-\u06f9]/g, digit => digit.charCodeAt(0) & 15)
        .replace(/[\s().\-\u200e\u200f]/g, '')
        .replace(/^(?:\+|00)?20(?=1)/, '0');
    return /^01[0125]\d{8}$/.test(phone) ? phone : null;
}

// Legacy records have no canonical index. Read only IDs and phone numbers,
// never credentials, and stop as soon as an ambiguous match is found.
async function lookupPhone(value, { login = false, exclude } = {}) {
    const phone = normalizePhone(value);
    if (!phone) {
        // Preserve exact login for older nonstandard identifiers.
        if (login && typeof value === 'string' && value.trim()) {
            return Worker.findOne({ phone: value.trim() }).select('+password +sessionVersion');
        }
        throw new AppError('Enter a valid Egyptian mobile number', 400);
    }

    let match;
    for await (const row of Worker.find({}, 'phone').lean().cursor()) {
        if (normalizePhone(row.phone) !== phone || String(row._id) === String(exclude)) continue;
        if (!login || match) {
            throw new AppError('Phone number conflict. Contact your administrator.', 409);
        }
        match = row;
    }
    if (!login) return phone;
    return match ? Worker.findOne({ _id: match._id, phone: match.phone }).select('+password +sessionVersion') : null;
}

module.exports = { normalizePhone, lookupPhone };
