/**
 * Newsletter consent. Opt-in only: an address is subscribed only when the person ticks the box at signup.
 * Sending is not here yet: campaigns go out through our SES (services/mailer.js) from the admin console.
 *
 * Table newsletter_subscribers: one row per email. consent_at = when they opted in (never set without a tick),
 * unsubscribed_at = when they opted out (set by the unsubscribe link or the preference toggle).
 */
const crypto = require('crypto');
const db = require('../config/db');
const { log } = require('../utils/logger');

const SECRET = process.env.NEWSLETTER_SECRET || process.env.JWT_SECRET || 'newsletter-dev-secret';

const tableReady = db.query(`
  CREATE TABLE IF NOT EXISTS newsletter_subscribers (
    email TEXT PRIMARY KEY,
    consent_at TIMESTAMPTZ NOT NULL,
    source TEXT NOT NULL DEFAULT 'signup',
    unsubscribed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`).catch((e) => log.error('[newsletter] table not ready', { error: e.message }));

const norm = (email) => String(email || '').trim().toLowerCase();

/** Record an opt-in. Called only when the person ticked the box. Re-subscribing clears an earlier opt-out. */
async function recordConsent(email, source = 'signup') {
  await tableReady;
  const e = norm(email);
  if (!e) return false;
  await db.query(
    `INSERT INTO newsletter_subscribers (email, consent_at, source) VALUES ($1, NOW(), $2)
     ON CONFLICT (email) DO UPDATE SET consent_at = NOW(), source = EXCLUDED.source, unsubscribed_at = NULL, updated_at = NOW()`,
    [e, source]
  );
  return true;
}

/** Signed token for the unsubscribe link: HMAC of the address. */
function unsubscribeToken(email) {
  return crypto.createHmac('sha256', SECRET).update(norm(email)).digest('hex').slice(0, 32);
}

async function unsubscribe(email, token) {
  // returns { ok, changed }; the caller records the event for the campaign when one is known
  await tableReady;
  const e = norm(email);
  const ok = e && token && token.length === 32 && crypto.timingSafeEqual(Buffer.from(token), Buffer.from(unsubscribeToken(e)));
  if (!ok) return { ok: false };
  const r = await db.query(`UPDATE newsletter_subscribers SET unsubscribed_at = NOW(), updated_at = NOW() WHERE email = $1 AND unsubscribed_at IS NULL`, [e]);
  return { ok: true, changed: r.rowCount > 0 };
}

/** Addresses that may receive a newsletter now: opted in and not unsubscribed. */
async function activeSubscribers() {
  await tableReady;
  const { rows } = await db.query(`SELECT email FROM newsletter_subscribers WHERE unsubscribed_at IS NULL AND bounced_at IS NULL AND complaint_at IS NULL ORDER BY consent_at`);
  return rows.map((r) => r.email);
}

module.exports = { recordConsent, unsubscribeToken, unsubscribe, activeSubscribers };
