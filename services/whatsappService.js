const sanitizeTemplateText = (value) => {
    return String(value || '')
        .replace(/[\r\n\t]+/g, ' ')
        .replace(/ {2,}/g, ' ')
        .trim();
};

const sendWhatsAppMessage = async (
    to,
    {
        basePackageDetails,
        addOnDetails,
        washDetailsUrl,
    }
) => {
    const token = process.env.WHATSAPP_ACCESS_TOKEN;
    const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;

    if (!token || !phoneNumberId) {
        throw new Error('WhatsApp configuration is missing');
    }

    if (!to) {
        throw new Error('Customer phone number is missing');
    }

    if (!basePackageDetails) {
        throw new Error('Base package details are missing');
    }

    if (!washDetailsUrl) {
        throw new Error('Wash details URL is missing');
    }

    let phone = String(to).replace(/\D/g, '');

    if (phone.startsWith('0')) {
        phone = `20${phone.substring(1)}`;
    }

    const response = await fetch(
        `https://graph.facebook.com/v23.0/${phoneNumberId}/messages`,
        {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${token}`,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({
                messaging_product: 'whatsapp',
                recipient_type: 'individual',
                to: phone,
                type: 'template',
                template: {
                    name: 'flash_wash_completed_details',
                    language: {
                        code: 'ar',
                    },
                    components: [
                        {
                            type: 'body',
                            parameters: [
                                {
                                    type: 'text',
                                    text: sanitizeTemplateText(basePackageDetails),
                                },
                                {
                                    type: 'text',
                                    text: sanitizeTemplateText(
                                        addOnDetails || 'لا توجد إضافات'
                                    ),
                                },
                                {
                                    type: 'text',
                                    text: sanitizeTemplateText(washDetailsUrl),
                                },
                            ],
                        },
                    ],
                },
            }),
        }
    );

    const data = await response.json();

    if (!response.ok) {
        console.error('WhatsApp API Error Details:', {
            status: response.status,
            error: data.error,
        });

        throw new Error(
            `WhatsApp API Error (${response.status}): ${data.error?.message || 'Unknown error'
            }`
        );
    }

    console.log('WhatsApp message accepted:', data.messages?.[0]?.id);

    return data;
};

module.exports = { sendWhatsAppMessage };
