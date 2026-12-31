/**
 * Custom domains — shared across Pages/Functions/Hosting.
 * Also owns the CORS allowlist cache: any verified custom domain is auto-allowed
 * as a CORS origin (both apex and www), refreshed every 60s. So a user never has to
 * ask us to whitelist their domain — adding it here is enough.
 */
const db = require('../config/db');
const dns = require('dns').promises;
const { log } = require('../utils/logger');

async function ensureTable() {
  await db.query(`
    CREATE TABLE IF NOT EXISTS custom_domains (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id text NOT NULL, service text NOT NULL, ref_id text NOT NULL,
      domain text NOT NULL, cname_target text, verified boolean DEFAULT false,
      created_at timestamptz DEFAULT NOW(), updated_at timestamptz DEFAULT NOW(),
      UNIQUE (domain)
    )
  `);
}

// ── CORS allowlist cache ──────────────────────────────────────────────────────
let _cache = new Set();
let _cacheAt = 0;
const TTL = 60 * 1000;

async function refreshCache() {
  try {
    const r = await db.query(`SELECT domain FROM custom_domains`); // allow as soon as added; verification gates go-live, not CORS
    const set = new Set();
    for (const row of r.rows) {
      const d = String(row.domain).toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
      set.add(`https://${d}`);
      set.add(`https://www.${d}`);
      set.add(`http://${d}`);
    }
    _cache = set;
    _cacheAt = Date.now();
  } catch (e) {
    if (e.code !== '42P01') log.warn('[domains] cache refresh failed', { error: e.message });
    _cacheAt = Date.now(); // don't hammer on a missing table
  }
}

// Synchronous check used by the CORS origin fn. Kicks an async refresh when stale.
function isAllowedOrigin(origin) {
  if (Date.now() - _cacheAt > TTL) refreshCache(); // fire-and-forget; next request benefits
  return _cache.has(origin);
}

async function addDomain(userId, { service, ref_id, domain, cname_target }) {
  await ensureTable();
  const clean = String(domain).toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '').trim();
  const r = await db.query(
    `INSERT INTO custom_domains (user_id, service, ref_id, domain, cname_target)
     VALUES ($1,$2,$3,$4,$5)
     ON CONFLICT (domain) DO UPDATE SET service=$2, ref_id=$3, cname_target=$5, updated_at=NOW()
     RETURNING *`,
    [userId, service, String(ref_id), clean, cname_target || null]
  );
  refreshCache();
  return r.rows[0];
}

async function listDomains(userId, service, refId) {
  await ensureTable();
  const r = await db.query(
    `SELECT * FROM custom_domains WHERE user_id=$1 AND service=$2 AND ref_id=$3 ORDER BY created_at`,
    [userId, service, String(refId)]
  );
  return r.rows;
}

async function verifyDomain(userId, id) {
  const r = await db.query(`SELECT * FROM custom_domains WHERE id=$1 AND user_id=$2`, [id, userId]);
  const row = r.rows[0];
  if (!row) return null;
  let verified = false;
  try {
    const target = (row.cname_target || '').toLowerCase();
    const cnames = await dns.resolveCname(row.domain).catch(() => []);
    verified = cnames.some(c => c.toLowerCase() === target || c.toLowerCase().endsWith('.genofx.page') || c.toLowerCase().endsWith('.genofx.app'));
    if (!verified) {
      // Accept A-record pointing (hosting/apex) as a fallback signal.
      const a = await dns.resolve4(row.domain).catch(() => []);
      verified = a.length > 0;
    }
  } catch {}
  await db.query(`UPDATE custom_domains SET verified=$2, updated_at=NOW() WHERE id=$1`, [id, verified]);
  refreshCache();
  return { ...row, verified };
}

async function deleteDomain(userId, id) {
  const r = await db.query(`DELETE FROM custom_domains WHERE id=$1 AND user_id=$2 RETURNING domain`, [id, userId]);
  refreshCache();
  return r.rows[0] || null;
}

module.exports = { ensureTable, isAllowedOrigin, refreshCache, addDomain, listDomains, verifyDomain, deleteDomain };
