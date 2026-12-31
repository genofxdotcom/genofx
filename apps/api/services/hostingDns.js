/**
 * Per-app DNS for hosted apps: {slug}.genofx.app -> the IP of the node the app runs on.
 * Needed because a region node has its own IP; the wildcard record only reaches the default node.
 * Uses the Cloudflare API (CF_API_TOKEN, zone genofx.app). Records are DNS-only (not proxied) so Traefik
 * can complete the Let's Encrypt HTTP challenge on the node.
 */
const { log } = require('../utils/logger');
const ZONE = process.env.CF_ZONE_GENOFX_APP || '2c64336fe64d9b4078ad9130a5a2d9b8';
const DOMAIN = 'genofx.app';

const token = () => process.env.CF_API_TOKEN || process.env.CLOUDFLARE_API_TOKEN || '';

async function cf(method, path, body) {
  const res = await fetch(`https://api.cloudflare.com/client/v4/zones/${ZONE}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token()}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  if (!json.success) throw new Error(`cloudflare ${method} ${path}: ${(json.errors || [])[0]?.message || res.status}`);
  return json;
}

const fqdn = (slug) => `${slug}.${DOMAIN}`;

async function findRecord(slug) {
  const r = await cf('GET', `/dns_records?type=A&name=${encodeURIComponent(fqdn(slug))}`);
  return (r.result || [])[0] || null;
}

/** Point {slug}.genofx.app at ip. Idempotent. */
async function upsertAppRecord(slug, ip) {
  const existing = await findRecord(slug);
  const body = { type: 'A', name: fqdn(slug), content: ip, ttl: 300, proxied: false };
  if (existing) {
    if (existing.content === ip) return { changed: false };
    await cf('PUT', `/dns_records/${existing.id}`, body);
  } else {
    await cf('POST', '/dns_records', body);
  }
  log.info('[dns] app record set', { host: fqdn(slug), ip });
  return { changed: true };
}

/** Remove the app's record. A missing record is not an error. */
async function deleteAppRecord(slug) {
  const existing = await findRecord(slug);
  if (!existing) return { removed: false };
  await cf('DELETE', `/dns_records/${existing.id}`);
  log.info('[dns] app record removed', { host: fqdn(slug) });
  return { removed: true };
}

module.exports = { upsertAppRecord, deleteAppRecord, fqdn };
