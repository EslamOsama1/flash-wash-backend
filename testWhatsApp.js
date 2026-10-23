require('dotenv').config({ path: './config.env' });

async function testWhatsAppTemplate() {
    const token = process.env.WHATSAPP_ACCESS_TOKEN;
    const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;

    // اكتب رقم المستلم بكود الدولة، بدون علامة +
    const recipientPhone = '201094549310';

    if (!token || !phoneNumberId) {
        console.error(
            'Missing WHATSAPP_ACCESS_TOKEN or WHATSAPP_PHONE_NUMBER_ID'
        );
        return;
    }

    const url =
        `https://graph.facebook.com/v23.0/${phoneNumberId}/messages`;

    const payload = {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: recipientPhone, type: 'template',
        template: {
            name: 'flash_wash_thank_you',
            language: { code: 'en_US', },
            components: [{
                type: 'body',
                parameters: [{ type: 'text', text: 'Islam', },

                ],
            },],
        },
    };
    try {
        const response = await fetch(url, {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${token}`,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(payload),
        });

        const result = await response.json();

        console.log('HTTP Status:', response.status);
        console.log(JSON.stringify(result, null, 2));

        if (response.ok && result.messages?.[0]?.id) {
            console.log('WhatsApp API accepted the message request.');
            console.log('Message ID:', result.messages[0].id);
        } else {
            console.error('WhatsApp message request failed.');
        }
    } catch (error) {
        console.error('Request Error:', error.message);
    }
}

testWhatsAppTemplate();
