const mongoose = require('mongoose');
const schema = new mongoose.Schema({
    phone: { type: String, required: true, unique: true },
    name: String,
    lastMessage: String,
    lastAt: Date,
    lastIncoming: Date,
    unread: { type: Number, default: 0 },
});
schema.index({ lastAt: -1, _id: -1 });
module.exports = mongoose.model('WhatsAppConversation', schema);
