const mongoose = require('mongoose');
const schema = new mongoose.Schema({
    phone: String,
    metaId: { type: String, unique: true, sparse: true },
    clientId: { type: String, unique: true, sparse: true },
    staff: String,
    role: String,
    direction: String,
    type: String,
    text: String,
    at: Date,
    status: String,
    // Status-only records expire if no matching send is ever recorded.
    expires: { type: Date, expires: 0 },
});
schema.index({ phone: 1, at: -1, _id: -1 });
module.exports = mongoose.model('WhatsAppMessage', schema);
