const dotenv = require('dotenv');

dotenv.config({ path: './config.env' });
const { GoogleGenAI } = require('@google/genai');

const ai = new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY,
});

exports.extractPaymentData = async (imageBuffer, mimeType) => {
    const response = await ai.models.generateContent({
        model: 'gemini-3.5-flash-lite',

        contents: [
            {
                inlineData: {
                    mimeType,
                    data: imageBuffer.toString('base64'),
                },
            },
            {
                text: `
Analyze this payment screenshot and extract all clearly visible payment information.

Return ONLY valid JSON using this exact structure:

{
"amount": number or null,
"transactionId": string or null,
"senderName": string or null,
"senderPhone": string or null,
"receiverName": string or null,
"receiverPhone": string or null,
"paymentMethod": string or null,
"date": string or null,
"time": string or null,
"status": string or null
}

Rules:

Do not guess or invent information.
Copy transactionId as text exactly as shown, preserving leading zeros. Use null if the reference is unreadable.
If a field is not visible or cannot be read clearly, return null.
amount must be a number without currency symbols.
Extract only information that is actually visible in the screenshot.
receiverPhone must contain only the recipient's phone number, if visibly shown.
receiverName must contain only the recipient's displayed name.
paymentMethod must identify the transfer method shown on the receipt, such as InstaPay or Mobile Wallet, only when clearly indicated.
status must reflect the transaction status explicitly shown on the receipt.
Extract the transaction date into date and the transaction time into time whenever visible.
If date or time is not visible, return null.
Do not treat a phone number as an InstaPay account alias.
Do not infer that the recipient's InstaPay alias matches a configured account unless the alias itself is explicitly visible.
        `,
            },
        ],
    });

    const cleanedText = response.text
        .replace(/```json/g, '')
        .replace(/```/g, '')
        .trim();

    return JSON.parse(cleanedText);
};





