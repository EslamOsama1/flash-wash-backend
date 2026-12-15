const express = require('express');
const crypto = require('node:crypto');
const mongoose = require('mongoose');
const { protect } = require('../middleware/protect');
const { restrictTo } = require('../middleware/restrictTo');
const Conversation = require('../models/WhatsAppConversation');
const Message = require('../models/WhatsAppMessage');
const { ingest, saveMessage, DAY } = require('../services/whatsappInbox');
const router = express.Router();
const Claim = mongoose.model('WhatsAppReplyClaim', new mongoose.Schema({
    _id: String,
}));

router.get('/webhook', (req, res) => {
    const q = req.query;
    if (!process.env.WHATSAPP_VERIFY_TOKEN || q['hub.mode'] !== 'subscribe' ||
        q['hub.verify_token'] !== process.env.WHATSAPP_VERIFY_TOKEN ||
        typeof q['hub.challenge'] !== 'string') return res.sendStatus(403);
    res.type('text/plain').send(q['hub.challenge']);
});

router.post('/webhook', express.raw({ type: 'application/json', inflate: false, limit: '3mb' }), async (req, res) => {
    const secret = process.env.WHATSAPP_APP_SECRET;
    const signature = req.get('x-hub-signature-256') || '';
    if (!secret || !Buffer.isBuffer(req.body) || !/^sha256=[a-f0-9]{64}$/.test(signature) ||
        !crypto.timingSafeEqual(Buffer.from(signature.slice(7), 'hex'),
            crypto.createHmac('sha256', secret).update(req.body).digest())) return res.sendStatus(403);
    const payload = JSON.parse(req.body.toString());
    await ingest(payload);
    res.sendStatus(200);
});

router.use(protect, restrictTo('admin', 'operational_manager'), express.json());
router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
});
const page = value => Math.min(10000, Math.max(1, parseInt(value, 10) || 1));
router.get('/conversations', async (req, res) => {
    const term = String(req.query.q || '').trim().slice(0, 80);
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const digits = term.replace(/\D/g, '').replace(/^0(?=1)/, '20');
    const filter = term ? { $or: [{ name: new RegExp(escaped, 'i') },
        ...(digits ? [{ phone: new RegExp(digits) }] : [])] } : {};
    res.json(await Conversation.find(filter).sort({ lastAt: -1, _id: -1 })
        .skip((page(req.query.page) - 1) * 30).limit(30).lean());
});

router.use('/conversations/:id', async (req, res, next) => {
    if (!mongoose.isObjectIdOrHexString(req.params.id)) return res.sendStatus(404);
    req.chat = await Conversation.findById(req.params.id);
    if (!req.chat) return res.sendStatus(404);
    next();
});
const path = '/conversations/:id';
router.get(path + '/messages', async (req, res) => {
    const messages = await Message.find({ phone: req.chat.phone }).sort({ at: -1, _id: -1 })
        .skip((page(req.query.page) - 1) * 50).limit(50 * Math.min(20, page(req.query.pages))).lean();
    res.json({ chat: req.chat, messages: messages.reverse() });
});
router.post(path + '/read', async (req, res) => {
    if (!Number.isInteger(req.body?.unread) || typeof req.body.lastIncoming !== 'string' ||
        !Number.isFinite(Date.parse(req.body.lastIncoming))) return res.sendStatus(400);
    // Only clear the snapshot the operator actually loaded.
    await Conversation.updateOne({ _id: req.chat._id, unread: req.body?.unread,
        lastIncoming: req.body?.lastIncoming }, { unread: 0 });
    res.sendStatus(204);
});

router.post(path + '/messages', async (req, res) => {
    const { text, clientId } = req.body || {};
    if (typeof text !== 'string' || !text.trim() || text.length > 4096 ||
        typeof clientId !== 'string' || !/^[a-z0-9-]{16,64}$/i.test(clientId)) return res.sendStatus(400);
    const { phone, lastIncoming } = req.chat;
    if (!lastIncoming || Date.now() - lastIncoming >= DAY) return res.sendStatus(409);
    const { WHATSAPP_ACCESS_TOKEN: token, WHATSAPP_PHONE_NUMBER_ID: number } = process.env;
    if (!token || !number) return res.sendStatus(503);
    try {
        await Claim.create({ _id: clientId });
    } catch (error) {
        if (error.code === 11000) return res.sendStatus(422);
        throw error;
    }
    const fields = { phone, clientId, text: text.trim(), direction: 'out', type: 'text',
        at: new Date(), staff: req.user.id, role: req.user.role };
    let metaId;
    try {
        const response = await fetch(`https://graph.facebook.com/v23.0/${number}/messages`, {
            method: 'POST', signal: AbortSignal.timeout(15000),
            headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ messaging_product: 'whatsapp', to: phone,
                type: 'text', text: { body: fields.text } }),
        });
        if (response.ok) metaId = (await response.json()).messages?.[0]?.id;
    } catch { /* Never log request headers or customer data. */ }
    if (!metaId) {
        await saveMessage({ ...fields, status: 'failed' });
        return res.sendStatus(502);
    }
    await saveMessage({ ...fields, metaId, status: 'accepted' });
    res.sendStatus(201);
});

router.use((err, req, res, next) => {
    const code = err.name === 'JsonWebTokenError' || err.name === 'TokenExpiredError' ? 401 : err.statusCode;
    res.sendStatus([400, 401, 403, 413, 415].includes(code) ? code : 500);
});
module.exports = router;
