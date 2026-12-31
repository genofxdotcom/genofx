/**
 * Cloudflare Turnstile server-side verification helper.
 *
 * Usage:
 *   const { verifyTurnstile } = require('../utils/turnstile');
 *   const ok = await verifyTurnstile(token);   // returns true | false
 *
 * Set TURNSTILE_SECRET_KEY in the backend .env.
 * If the secret key is not set, this helper returns true (disabled / dev mode).
 */

const VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

/**
 * Verify a Cloudflare Turnstile token.
 * @param {string|undefined} token  - The cf-turnstile-response token from the frontend.
 * @returns {Promise<boolean>}      - true if valid (or if Turnstile is not configured in dev)
 */
async function verifyTurnstile(token) {
  const turnstileSecret = process.env.TURNSTILE_SECRET_KEY || '';

  // If secret key not configured, skip verification (dev/staging without Turnstile)
  if (!turnstileSecret) return true;

  // Allow bypass in automated tests / CI environments
  if (process.env.SKIP_TURNSTILE === 'true') return true;

  if (!token) return false;

  try {
    const body = new URLSearchParams({
      secret: turnstileSecret,
      response: token,
    });

    const res = await fetch(VERIFY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });

    if (!res.ok) {
      console.warn('[Turnstile] Verify request failed with status', res.status);
      // Non-fatal: if Cloudflare is unreachable, allow the request through
      return true;
    }

    const data = await res.json();
    if (!data.success) {
      console.warn('[Turnstile] Verification failed', data['error-codes'] || []);
    }
    return data.success === true;
  } catch (err) {
    console.error('[Turnstile] Verify error (non-fatal):', err.message);
    // If Cloudflare is unreachable, allow request through rather than blocking all users
    return true;
  }
}

module.exports = { verifyTurnstile };
