/**
 * SES feedback for newsletters, delivered by SNS. Each notification is verified (AWS signature over the SNS fields,
 * certificate from an amazonaws.com host) before anything changes.
 *   Permanent bounce  -> address suppressed (bounced_at); campaign bounce recorded
 *   Complaint         -> address suppressed (complaint_at); campaign complaint recorded
 *   Transient bounce  -> recorded only (mailbox full etc.)
 */
const crypto = require('crypto');
const db = require('../config/db');
const { log } = require('../utils/logger');
const campaigns = require('./newsletterCampaignService');

const certCache = new Map();

function stringToSign(m) {
  const keys = m.Type === 'Notification'
    ? ['Message', 'MessageId', 'Subject', 'Timestamp', 'TopicArn', 'Type']
    : ['Message', 'MessageId', 'SubscribeURL', 'Timestamp', 'Token', 'TopicArn', 'Type'];
  return keys.filter((k) => m[k] !== undefined).map((k) => `${k}\n${m[k]}\n`).join('');
}

async function verifySns(m) {
  const url = new URL(m.SigningCertURL || '');
  if (url.protocol !== 'https:' || !/\.amazonaws\.com$/.test(url.hostname)) return false;
  if (!certCache.has(url.href)) {
    const pem = await (await fetch(url.href)).text();
    certCache.set(url.href, pem);
  }
  const alg = m.SignatureVersion === '2' ? 'RSA-SHA256' : 'RSA-SHA1';
  const v = crypto.createVerify(alg);
  v.update(stringToSign(m), 'utf8');
  return v.verify(certCache.get(url.href), m.Signature, 'base64');
}

async function handle(body) {
  let m;
  try { m = JSON.parse(body); } catch { return { ok: false, reason: 'not json' }; }
  if (!m || !m.Type) return { ok: false, reason: 'no type' };
  log.info('[newsletter] SNS message', { type: m.Type, topic: m.TopicArn, len: body.length });
  if (process.env.SES_EVENTS_TOPIC_ARN && m.TopicArn !== process.env.SES_EVENTS_TOPIC_ARN) return { ok: false, reason: 'wrong topic' };
  if (!(await verifySns(m).catch(() => false))) return { ok: false, reason: 'signature' };

  if (m.Type === 'SubscriptionConfirmation') {
    const u = new URL(m.SubscribeURL);
    if (u.protocol === 'https:' && /\.amazonaws\.com$/.test(u.hostname)) await fetch(u.href);
    log.info('[newsletter] SNS subscription confirmed');
    return { ok: true, kind: 'subscription' };
  }
  if (m.Type !== 'Notification') return { ok: true, kind: 'ignored' };

  const n = JSON.parse(m.Message);
  // configuration-set event destinations use eventType; the older notification format uses notificationType
  n.notificationType = n.notificationType || n.eventType;
  log.info('[newsletter] SES feedback', { type: n.notificationType, keys: Object.keys(n).slice(0, 8), bounce: n.bounce && n.bounce.bounceType, recipients: (n.bounce && n.bounce.bouncedRecipients || []).length });
  const campaignId = (n.mail && n.mail.tags && n.mail.tags.campaign && n.mail.tags.campaign[0]) || null;
  const campaignOk = campaignId && /^[0-9a-f-]{36}$/i.test(campaignId) ? campaignId : null;

  if (n.notificationType === 'Bounce') {
    const permanent = n.bounce && n.bounce.bounceType === 'Permanent';
    for (const r of (n.bounce && n.bounce.bouncedRecipients) || []) {
      const email = String(r.emailAddress || '').toLowerCase();
      if (!email) continue;
      await campaigns.record(campaignOk, email, 'bounce', n.bounce.bounceType);
      if (permanent) await db.query(`UPDATE newsletter_subscribers SET bounced_at = NOW(), updated_at = NOW() WHERE email = $1 AND bounced_at IS NULL`, [email]);
    }
    return { ok: true, kind: 'bounce' };
  }
  if (n.notificationType === 'Complaint') {
    for (const r of (n.complaint && n.complaint.complainedRecipients) || []) {
      const email = String(r.emailAddress || '').toLowerCase();
      if (!email) continue;
      await campaigns.record(campaignOk, email, 'complaint');
      await db.query(`UPDATE newsletter_subscribers SET complaint_at = NOW(), updated_at = NOW() WHERE email = $1 AND complaint_at IS NULL`, [email]);
    }
    return { ok: true, kind: 'complaint' };
  }
  return { ok: true, kind: 'ignored' };
}

module.exports = { handle, verifySns, stringToSign };
