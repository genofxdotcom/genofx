/**
 * Contact Form API Routes — Merged from genofx-service
 * Handles contact form submissions and sends email notifications via AWS SES
 */
const express = require('express');
const router = express.Router();
const { SESClient, SendEmailCommand } = require('@aws-sdk/client-ses');

let sesClient;

function initializeSesClient() {
  try {
    const region = process.env.GENOFX_REGION || process.env.AWS_REGION || 'ap-south-1';
    const accessKeyId = process.env.GENOFX_ACCESS_KEY_ID || process.env.AWS_ACCESS_KEY_ID;
    const secretAccessKey = process.env.GENOFX_SECRET_ACCESS_KEY || process.env.AWS_SECRET_ACCESS_KEY;
    if (!accessKeyId || !secretAccessKey) {
      console.error('[Contact] AWS credentials not available');
      return false;
    }
    sesClient = new SESClient({ region, credentials: { accessKeyId, secretAccessKey } });
    return true;
  } catch (err) {
    console.error('[Contact] Failed to initialize SES client:', err.message);
    return false;
  }
}

function isValidEmail(email) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email); }
function escapeHtml(str) {
  return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;');
}

router.post('/', async (req, res) => {
  try {
    if (!sesClient) initializeSesClient();
    const { name, email, subject, message, turnstileToken } = req.body;

    if (!name || !name.trim()) return res.status(400).json({ error: 'Name is required.' });
    if (!email || !isValidEmail(email)) return res.status(400).json({ error: 'A valid email address is required.' });
    if (!message || !message.trim()) return res.status(400).json({ error: 'Message is required.' });

    // Turnstile verification
    const isDev = process.env.NODE_ENV !== 'production';
    const turnstileSecret = process.env.TURNSTILE_SECRET_KEY || '';
    if (!isDev && turnstileSecret && turnstileToken) {
      try {
        const verifyRes = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ secret: turnstileSecret, response: turnstileToken }),
        });
        const verifyData = await verifyRes.json();
        if (!verifyData.success) return res.status(400).json({ error: 'Security check failed.' });
      } catch (verifyErr) {
        console.warn('[Contact] Turnstile verify error:', verifyErr.message);
      }
    } else if (!isDev && turnstileSecret && !turnstileToken) {
      return res.status(400).json({ error: 'Security token required.' });
    }

    const senderEmail = process.env.EMAIL_ADDRESS || 'hello@genofx.com';
    const recipientEmail = process.env.EMAIL_ADDRESS || 'hello@genofx.com';
    const subjectLine = subject ? `[GenOfX Contact] ${subject}` : '[GenOfX Contact] New message from website';

    const htmlBody = `<!DOCTYPE html><html><head><meta charset="UTF-8"/><style>body{font-family:'Arial',sans-serif;background:#f4f4f7;margin:0;padding:20px;color:#333}.container{max-width:600px;margin:0 auto;background:#fff;border-radius:8px;overflow:hidden;box-shadow:0 2px 8px rgba(0,0,0,0.1)}.header{background:#0f0f0f;padding:32px 40px}.header h1{color:#fff;margin:0;font-size:22px}.header p{color:#aaa;margin:4px 0 0;font-size:14px}.body{padding:32px 40px}.field{margin-bottom:20px}.field label{font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.5px;color:#888}.field p{margin:6px 0 0;font-size:15px;color:#222}.message-box{background:#f8f8fb;border-left:4px solid #7c3aed;border-radius:4px;padding:16px 20px;margin-top:6px;white-space:pre-line}.footer{background:#f4f4f7;padding:20px 40px;font-size:12px;color:#999;text-align:center}a{color:#7c3aed}</style></head><body><div class="container"><div class="header"><h1>New Contact Message</h1><p>Submitted via genofx.com contact form</p></div><div class="body"><div class="field"><label>From</label><p>${escapeHtml(name)} &lt;<a href="mailto:${escapeHtml(email)}">${escapeHtml(email)}</a>&gt;</p></div>${subject ? `<div class="field"><label>Subject</label><p>${escapeHtml(subject)}</p></div>` : ''}<div class="field"><label>Message</label><div class="message-box">${escapeHtml(message)}</div></div></div><div class="footer">This message was sent from the GenOfX contact form.</div></div></body></html>`;
    const textBody = `New contact form submission\n\nFrom: ${name} <${email}>\n${subject ? `Subject: ${subject}\n` : ''}Message:\n${message}`;

    if (!sesClient) return res.status(503).json({ error: 'Email service temporarily unavailable.' });

    await sesClient.send(new SendEmailCommand({
      Source: senderEmail, Destination: { ToAddresses: [recipientEmail] }, ReplyToAddresses: [email],
      Message: {
        Subject: { Data: subjectLine, Charset: 'UTF-8' },
        Body: { Html: { Data: htmlBody, Charset: 'UTF-8' }, Text: { Data: textBody, Charset: 'UTF-8' } },
      },
    }));

    res.status(200).json({ success: true, message: 'Your message has been sent.' });
  } catch (err) {
    console.error('[Contact] Error:', err);
    res.status(500).json({ error: 'Failed to send message.' });
  }
});

module.exports = router;