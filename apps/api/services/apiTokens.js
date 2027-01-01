/**
 * Long-lived access tokens: `gfx_live_…`, for the CLI, MCP clients and CI (GitHub Actions, scripts).
 *
 * Issued by the device flow (CLI), the OAuth flow (MCP) or a dashboard action. Only the SHA-256 hash is stored;
 * the plaintext is shown once, at issue time. authMiddleware accepts these tokens the same way as a session JWT.
 */
const crypto = require('crypto');
const db = require('../config/db');

const PREFIX = 'gfx_live_';
const DEFAULT_DAYS = 90;
let ready = null;
const ensureTable = () => (ready ||= db.query(`
  CREATE TABLE IF NOT EXISTS api_tokens (
    id UUID PRIMARY KEY,
    user_id TEXT NOT NULL,
    kind TEXT NOT NULL,            -- cli | mcp | ci
    name TEXT NOT NULL DEFAULT '',
    token_hash TEXT NOT NULL UNIQUE,
    prefix TEXT NOT NULL,          -- first characters, for the list in Settings
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_used_at TIMESTAMPTZ,
    expires_at TIMESTAMPTZ,
    revoked_at TIMESTAMPTZ
  )`).then(() => db.query(`CREATE INDEX IF NOT EXISTS api_tokens_user ON api_tokens (user_id)`)));

const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');

/** Mint a token for a user. Returns the plaintext (once) and its row id. */
async function issue({ userId, kind, name = '', days = DEFAULT_DAYS }) {
  await ensureTable();
  const plain = PREFIX + crypto.randomBytes(32).toString('base64url');
  const id = crypto.randomUUID();
  const expires = days ? new Date(Date.now() + days * 86400e3) : null;
  await db.query(
    `INSERT INTO api_tokens (id, user_id, kind, name, token_hash, prefix, expires_at) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [id, String(userId), kind, String(name).slice(0, 80), sha256(plain), plain.slice(0, 14), expires]);
  return { token: plain, id, expiresAt: expires };
}

/** Resolve a presented token to its user, or null. Touches last_used_at (best effort). */
async function verify(plain) {
  if (!String(plain || '').startsWith(PREFIX)) return null;
  await ensureTable();
  const r = await db.query(
    `SELECT id, user_id, kind FROM api_tokens WHERE token_hash=$1 AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > NOW())`,
    [sha256(plain)]);
  const row = r.rows[0];
  if (!row) return null;
  db.query(`UPDATE api_tokens SET last_used_at=NOW() WHERE id=$1`, [row.id]).catch(() => {});
  return { sub: row.user_id, id: row.user_id, tokenId: row.id, kind: row.kind, via: 'api_token' };
}

async function list(userId) {
  await ensureTable();
  return (await db.query(
    `SELECT id, kind, name, prefix, created_at, last_used_at, expires_at FROM api_tokens
     WHERE user_id=$1 AND revoked_at IS NULL ORDER BY created_at DESC`, [String(userId)])).rows;
}

async function revoke(userId, id) {
  await ensureTable();
  const r = await db.query(`UPDATE api_tokens SET revoked_at=NOW() WHERE id=$1 AND user_id=$2 AND revoked_at IS NULL`, [id, String(userId)]);
  return r.rowCount > 0;
}

module.exports = { issue, verify, list, revoke, ensureTable, PREFIX, sha256 };
