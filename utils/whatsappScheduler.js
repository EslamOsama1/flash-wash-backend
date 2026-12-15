const cron = require('node-cron');
const { saveMessage } = require('../services/whatsappInbox');
const WashOrder = require('../models/WashOrder');
const {
    sendWhatsAppMessage,
    InvalidWhatsAppRecipientError,
} = require('../services/whatsappService');

const startWhatsAppScheduler = () => {
    const configuredUrl = process.env.FRONTEND_URL;
    let frontendUrl;

    try {
        const url = new URL(configuredUrl);
        if (
            !['http:', 'https:'].includes(url.protocol) ||
            url.username || url.password ||
            url.pathname !== '/' || url.search || url.hash
        ) {
            throw new Error('Expected an HTTP(S) origin');
        }
        frontendUrl = url.origin;
    } catch {
        console.error('WhatsApp scheduler disabled: FRONTEND_URL must be a valid HTTP(S) origin');
        return;
    }

    console.log('WhatsApp scheduler started');

    // Check for due notifications every minute.
    cron.schedule('* * * * *', async () => {
        try {
            const now = new Date();

            const orders = await WashOrder.find({
                status: 'completed',
                whatsappNotificationStatus: 'pending',
                whatsappSendAt: { $lte: now },
            })
                .select('_id')
                .limit(10);

            for (const order of orders) {
                let claimedOrder;
                try {
                    // Claim the order to prevent duplicate sending.
                    claimedOrder = await WashOrder.findOneAndUpdate(
                        {
                            _id: order._id,
                            status: 'completed',
                            whatsappNotificationStatus: 'pending',
                            whatsappSendAt: { $lte: new Date() },
                        },
                        {
                            $set: {
                                whatsappNotificationStatus: 'processing',
                            },
                        },
                        { new: true }
                    );

                    if (!claimedOrder) continue;

                    // Load package names and descriptions directly from MongoDB.
                    await claimedOrder.populate([
                        {
                            path: 'package',
                            select: 'name description',
                        },
                        {
                            path: 'addOns',
                            select: 'name description',
                        },
                    ]);

                    const basePackage = claimedOrder.package;

                    if (!basePackage) {
                        throw new Error(
                            'Base package not found for this order'
                        );
                    }

                    // Base package details: preserve Arabic database content.
                    const basePackageDetails = [
                        basePackage.name,
                        basePackage.description,
                    ]
                        .filter(Boolean)
                        .join(' - ');

                    // Add-ons section or promotional message.
                    let addOnDetails;

                    if (
                        Array.isArray(claimedOrder.addOns) &&
                        claimedOrder.addOns.length > 0
                    ) {
                        const selectedAddOns = claimedOrder.addOns
                            .map((addOn) =>
                                [
                                    addOn.name,
                                    addOn.description,
                                ]
                                    .filter(Boolean)
                                    .join(' - ')
                            )
                            .filter(Boolean);

                        addOnDetails = selectedAddOns.length > 0
                            ? `✨ الباقات الإضافية اللي اخترتها:\n${selectedAddOns
                                .map((addOn) => `• ${addOn}`)
                                .join('\n')}`
                            : 'المرة الجاية، متنساش تجرّب باقات إضافية عشان تدّي عربيتك عناية أكتر ❤️';
                    } else {
                        addOnDetails =
                            'المرة الجاية، متنساش تجرّب باقات إضافية عشان تدّي عربيتك عناية أكتر ❤️';
                    }

                    // Send the approved WhatsApp template.
                    const result = await sendWhatsAppMessage(
                        claimedOrder.phone,
                        {
                            basePackageDetails,
                            addOnDetails,
                            washDetailsUrl: `${frontendUrl}/rating/${claimedOrder._id}`,
                        }
                    );

                    if (!result.messages?.[0]?.id) {
                        throw new Error(
                            'WhatsApp API did not return a message ID'
                        );
                    }

                    // Mark the notification as sent to the WhatsApp API.
                    claimedOrder.whatsappNotificationStatus = 'sent';
                    claimedOrder.whatsappSentAt = new Date();

                    await claimedOrder.save();
                    try {
                        await saveMessage({
                            metaId: result.messages[0].id, phone: result.recipientPhone,
                            at: claimedOrder.whatsappSentAt, type: 'template', direction: 'out',
                            status: 'accepted',
                            text: [basePackageDetails, addOnDetails, `${frontendUrl}/rating/${claimedOrder._id}`].join('\n'),
                        });
                    } catch {
                        console.error('WhatsApp notification history write failed');
                    }

                    console.log('WhatsApp notification accepted');
                } catch (error) {
                    const invalidRecipient = error instanceof InvalidWhatsAppRecipientError;
                    console.error(invalidRecipient ? 'Invalid WhatsApp recipient' : 'WhatsApp notification failed');

                    await WashOrder.findOneAndUpdate(
                        {
                            _id: order._id,
                            whatsappNotificationStatus: 'processing',
                        },
                        {
                            $set: {
                                whatsappNotificationStatus: invalidRecipient
                                    ? 'invalid_recipient'
                                    : 'pending',
                            },
                        }
                    );
                }
            }
        } catch (error) {
            console.error(
                'WhatsApp scheduler error:',
                'Processing failed'
            );
        }
    });
};

module.exports = startWhatsAppScheduler;
