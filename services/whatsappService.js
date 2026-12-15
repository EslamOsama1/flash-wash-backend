const sanitizeTemplateText = (value) => {
    return String(value || '')
        .replace(/[\r\n\t]+/g, ' ')
        .replace(/ {2,}/g, ' ')
        .trim();
};

class InvalidWhatsAppRecipientError extends Error {
    constructor() {
        super('Expected a valid Egyptian mobile number');
        this.name = 'InvalidWhatsAppRecipientError';
    }
}

const sendWhatsAppMessage = async (
    to,
    {
        basePackageDetails,
        addOnDetails,
        washDetailsUrl,
    }
) => {
    const compact = typeof to === 'string' ? to
        .replace(/[\u0660-\u0669]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
        .replace(/[\u06f0-\u06f9]/g, (digit) => String(digit.charCodeAt(0) - 0x06f0))
        .replace(/[\s()-]/g, '') : '';
    const mobile = /^(?:0|(?:\+|00)?20)?(1[0125][0-9]{8})$/.exec(compact);
    if (!mobile) throw new InvalidWhatsAppRecipientError();

    const phone = `20${mobile[1]}`;
    const token = process.env.WHATSAPP_ACCESS_TOKEN;
    const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;

    if (!token || !phoneNumberId) {
        throw new Error('WhatsApp configuration is missing');
    }

    if (!basePackageDetails) {
        throw new Error('Base package details are missing');
    }

    if (!washDetailsUrl) {
        throw new Error('Wash details URL is missing');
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
                    name: 'flash_wash_completed_detailsflash_wash_completed_details',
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
            code: data.error?.code,
            subcode: data.error?.error_subcode,
            traceId: data.error?.fbtrace_id,
        });

        throw new Error(`WhatsApp API Error (${response.status})`);
    }

    console.log('WhatsApp message accepted:', data.messages?.[0]?.id);

    return data;
};

module.exports = { sendWhatsAppMessage, InvalidWhatsAppRecipientError };
