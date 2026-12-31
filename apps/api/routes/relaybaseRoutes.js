/**
 * relaybaseRoutes.js — External newsletter (Relaybase) subscriber data source.
 *
 * Relaybase GETs this URL on Test connection / Refresh / scheduled sync and expects
 * a JSON array of contacts: [{ email, name }, ...]. We expose the GenofX user list.
 *
 * AUTH (per Relaybase spec):
 *   - Default:  Authorization: Bearer <RELAYBASE_DATASOURCE_TOKEN>   (Header name blank/Authorization)
 *   - Custom header: X-API-Key: <token>  (raw token, no "Bearer ") — also accepted here.
 *   Returns 401 when the token is missing/invalid so Test connection fails clearly.
 *
 * FILTERING (advanced — all via query params, so one source can power many segments):
 *   plan=free|pro|enterprise         exact user.plan
 *   verified=true|false              email_verified
 *   advertiser=true|false            is_advertiser
 *   provider=google|github|local     auth_provider
 *   created_after=ISO                created_at >=
 *   created_before=ISO               created_at <=
 *   active_since=ISO                 last_login_at >=
 *   min_credits=<cents>              credit_balance_cents >=
 *   domain=<emailDomain>             email ILIKE %@domain
 *   search=<text>                    email/full_name/username ILIKE
 *   limit=<n> (default all, max 100000)
 *   Multiple filters combine with AND.
 *
 * Mounted PUBLIC (no app JWT) at /api/relaybase — guarded by its own bearer token.
 */
const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const db = require('../config/db');
const { log } = require('../utils/logger');

function timingSafeEqualStr(a, b) {
  const ab = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  if (ab.length !== bb.length) return false;
  return crypto.timingSafeEqual(ab, bb);
}

function presentedToken(req) {
  const auth = req.headers['authorization'] || '';
  if (/^bearer\s+/i.test(auth)) return auth.replace(/^bearer\s+/i, '').trim();
  // Custom header: Relaybase sends the raw token as the header value (no Bearer).
  const xkey = req.headers['x-api-key'] || req.headers['x-relaybase-token'];
  if (xkey) return String(xkey).trim();
  if (auth) return auth.trim(); // raw Authorization value
  return '';
}

// GET /api/relaybase/subscribers — the data source Relaybase polls.
router.get('/subscribers', async (req, res) => {
  const expected = process.env.RELAYBASE_DATASOURCE_TOKEN;
  if (!expected) {
    log.error('[relaybase] RELAYBASE_DATASOURCE_TOKEN not configured');
    return res.status(500).json({ error: 'Data source not configured' });
  }
  const token = presentedToken(req);
  if (!token || !timingSafeEqualStr(token, expected)) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  try {
    const where = ['email IS NOT NULL', "email <> ''", 'email LIKE \'%@%\''];
    const params = [];
    const q = req.query;
    const add = (clause, val) => { params.push(val); where.push(clause.replace('$?', `$${params.length}`)); };

    if (q.plan) add('plan = $?', String(q.plan));
    if (q.provider) add('auth_provider = $?', String(q.provider));
    if (q.verified === 'true') where.push('email_verified = true');
    if (q.verified === 'false') where.push('(email_verified = false OR email_verified IS NULL)');
    if (q.advertiser === 'true') where.push('is_advertiser = true');
    if (q.advertiser === 'false') where.push('(is_advertiser = false OR is_advertiser IS NULL)');
    if (q.created_after) add('created_at >= $?', new Date(q.created_after));
    if (q.created_before) add('created_at <= $?', new Date(q.created_before));
    if (q.active_since) add('last_login_at >= $?', new Date(q.active_since));
    if (q.min_credits) add('COALESCE(credit_balance_cents,0) >= $?', parseInt(q.min_credits, 10) || 0);
    if (q.domain) add('email ILIKE $?', `%@${String(q.domain).replace(/[%_]/g, '')}`);
    if (q.search) {
      const p = `%${String(q.search)}%`;
      const i = params.length;
      params.push(p, p, p);
      where.push(`(email ILIKE $${i + 1} OR full_name ILIKE $${i + 2} OR username ILIKE $${i + 3})`);
    }

    const limit = Math.min(parseInt(q.limit, 10) || 100000, 100000);
    const sql = `SELECT email, full_name, username FROM users WHERE ${where.join(' AND ')} ORDER BY created_at DESC LIMIT ${limit}`;
    const r = await db.query(sql, params);

    const contacts = r.rows.map(u => {
      const email = String(u.email).trim().toLowerCase();
      const name = (u.full_name && u.full_name.trim())
        || (u.username && u.username.trim())
        || email.split('@')[0];
      return { email, name };
    });

    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json(contacts);
  } catch (e) {
    log.error('[relaybase] query failed', { error: e.message });
    return res.status(500).json({ error: 'Failed to build subscriber list' });
  }
});

module.exports = router;
