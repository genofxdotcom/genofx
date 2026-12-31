/**
 * Mailer — AWS SES v2 SDK (HTTP-based, Workers-compatible)
 *
 * Replaces nodemailer SMTP transport with direct SES API calls.
 * No TCP sockets needed — works in Cloudflare Workers.
 *
 * Credentials: Uses AWS_ACCESS_KEY_ID + AWS_SECRET_ACCESS_KEY from env.
 * Region: ap-south-1 (Mumbai)
 * From: noreply@genofx.com (configurable via MAIL_FROM_EMAIL env)
 *
 * Prerequisites:
 *   - genofx.com domain verified in SES ap-south-1
 *   - Production access enabled (to send to non-verified addresses)
 */

const { SESv2Client, SendEmailCommand } = require('@aws-sdk/client-sesv2');

let _client = null;

function getClient() {
  if (_client) return _client;
  _client = new SESv2Client({
    region: 'ap-south-1',
    credentials: {
      accessKeyId: process.env.AWS_ACCESS_KEY_ID || process.env.SMTP_USER,
      secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
    },
  });
  return _client;
}

/**
 * Send an email via SES v2 API.
 * @param {object} opts - { to, subject, html, text, fromEmail, fromName }
 * @returns {Promise<{ messageId: string } | null>}
 */
async function sendMail({ to, cc, subject, html, text, fromEmail, fromName }) {
  const from = fromEmail || process.env.MAIL_FROM_EMAIL || 'noreply@genofx.com';
  const name = fromName || process.env.MAIL_FROM_NAME || 'GenofX';
  const fromAddress = name ? `${name} <${from}>` : from;

  if (!to || (Array.isArray(to) && to.length === 0) || !subject) {
    console.warn('[Mailer] Missing to or subject, skipping');
    return null;
  }

  try {
    const client = getClient();
    const ccArr = Array.isArray(cc) ? cc : (cc ? [cc] : []);
    const result = await client.send(new SendEmailCommand({
      FromEmailAddress: fromAddress,
      Destination: {
        ToAddresses: Array.isArray(to) ? to : [to],
        ...(ccArr.length ? { CcAddresses: ccArr } : {}),
      },
      Content: {
        Simple: {
          Subject: { Data: subject, Charset: 'UTF-8' },
          Body: {
            ...(html ? { Html: { Data: html, Charset: 'UTF-8' } } : {}),
            ...(text ? { Text: { Data: text, Charset: 'UTF-8' } } : {}),
          },
        },
      },
    }));

    console.log('[Mailer] Sent:', { to, subject, messageId: result.MessageId });
    return { messageId: result.MessageId };
  } catch (e) {
    console.error('[Mailer] Send failed:', { to, subject, error: e.message });
    return null;
  }
}

/**
 * Send to multiple recipients (one email per recipient for personalization).
 */
async function sendBulk(recipients, templateFn) {
  const results = [];
  for (const recipient of recipients) {
    const { to, subject, html, text } = templateFn(recipient);
    const result = await sendMail({ to, subject, html, text });
    results.push({ to, success: !!result });
  }
  return results;
}

module.exports = { sendMail, sendBulk };
