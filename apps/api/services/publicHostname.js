/**
 * Public hostnames for functions/workers: {slug}-{username}.genofx.tech
 * (Cloudflare-style, flattened to one DNS label because the free Universal SSL
 * wildcard only covers first-level *.genofx.tech.)
 *
 * The label is stored in user_functions.public_hostname / user_workers.public_hostname
 * and the dispatch worker sends it straight to /api/functions/public-invoke/:id,
 * which resolves rows by public_hostname OR by UUID id.
 */

const db = require('../config/db');

const sanitize = (s) => String(s || '')
  .toLowerCase()
  .replace(/[^a-z0-9-]+/g, '-')
  .replace(/-+/g, '-')
  .replace(/^-+|-+$/g, '')
  .slice(0, 40) || 'fn';

/** Compute a unique {slug}-{username} label across functions AND workers. */
async function computePublicHostname(userId, slug) {
  // userId here is the JWT sub: the Cognito sub (users.id) for Cognito users,
  // or the cognito_username for local-auth users — match either.
  const u = await db.query(
    `SELECT COALESCE(username, cognito_username) AS name FROM users WHERE id::text=$1 OR cognito_username=$1`,
    [userId]
  ).catch(() => ({ rows: [] }));
  const uname = sanitize((u.rows[0] || {}).name).slice(0, 20) || 'user';
  const base = `${sanitize(slug)}-${uname}`.slice(0, 63);

  // Ensure label uniqueness across both tables (they share the genofx.tech zone)
  let label = base;
  for (let i = 2; i < 100; i++) {
    const taken = await db.query(
      `SELECT 1 FROM user_functions WHERE public_hostname=$1
       UNION ALL SELECT 1 FROM user_workers WHERE public_hostname=$1 LIMIT 1`,
      [label]
    );
    if (!taken.rows.length) return label;
    const suffix = `-${i}`;
    label = base.slice(0, 63 - suffix.length) + suffix;
  }
  return `${base.slice(0, 53)}-${Date.now().toString(36)}`;
}

const publicUrl = (hostname) => hostname ? `https://${hostname}.genofx.tech` : null;

module.exports = { computePublicHostname, publicUrl, sanitize };

/** The address a user should see for a function/worker: pretty {slug}-{username}.genofx.tech,
 *  falling back to the UUID dispatch URL only for rows that predate public hostnames. */
const functionUrl = (row) => (row && row.public_hostname)
  ? `https://${row.public_hostname}.genofx.tech`
  : `https://function.genofx.com/${row ? row.id : ''}`;
module.exports.functionUrl = functionUrl;
