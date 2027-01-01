/**
 * Browser sign-in for the CLI and MCP clients. Mounted at:
 *   /api/cli-auth   device flow for `genofx auth login` (RFC 8628 shape)
 *   /api/oauth      OAuth 2.1 authorization code + PKCE for MCP clients (dynamic registration, RFC 7591)
 *   /.well-known/…  discovery (RFC 9728 resource metadata, RFC 8414 authorization server metadata)
 *
 * The browser pages live on the dashboard: dash.genofx.com/auth/cli (approve a code) and /auth/mcp (consent).
 * Both call these endpoints with the user's session. Every token issued here is a `gfx_live_` token (services/apiTokens).
 */
const crypto = require('crypto');
const express = require('express');
const db = require('../config/db');
const { requireAuth } = require('../middleware/auth');
const tokens = require('../services/apiTokens');

const API = process.env.PUBLIC_API_URL || 'https://api.genofx.com';
const DASH = process.env.DASHBOARD_URL || 'https://dash.genofx.com';
const DEVICE_TTL_S = 600;
const DEVICE_INTERVAL_S = 5;
const CODE_TTL_S = 300;
const sha = tokens.sha256;

let ready = null;
const ensureTables = () => (ready ||= (async () => {
  await tokens.ensureTable();
  await db.query(`CREATE TABLE IF NOT EXISTS device_codes (
    device_hash TEXT PRIMARY KEY, user_code TEXT NOT NULL UNIQUE, status TEXT NOT NULL DEFAULT 'pending',
    user_id TEXT, client_name TEXT, expires_at TIMESTAMPTZ NOT NULL, last_poll_at TIMESTAMPTZ, consumed BOOLEAN NOT NULL DEFAULT FALSE)`);
  await db.query(`CREATE TABLE IF NOT EXISTS oauth_clients (
    client_id TEXT PRIMARY KEY, client_name TEXT NOT NULL, redirect_uris JSONB NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
  await db.query(`CREATE TABLE IF NOT EXISTS oauth_codes (
    code_hash TEXT PRIMARY KEY, client_id TEXT NOT NULL, redirect_uri TEXT NOT NULL, code_challenge TEXT NOT NULL,
    user_id TEXT NOT NULL, expires_at TIMESTAMPTZ NOT NULL, used BOOLEAN NOT NULL DEFAULT FALSE)`);
})());

// Unambiguous alphabet (no I, O, 0, 1): people type these codes by hand.
const ALPHA = 'BCDFGHJKLMNPQRSTVWXZ';
const userCode = () => {
  const b = crypto.randomBytes(8);
  let s = '';
  for (let i = 0; i < 8; i++) s += ALPHA[b[i] % ALPHA.length];
  return `${s.slice(0, 4)}-${s.slice(4)}`;
};
const normCode = (c) => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^(.{4})(.{4})$/, '$1-$2');

const oauthError = (res, code, description, status = 400) => res.status(status).json({ error: code, error_description: description });

// ─── discovery ────────────────────────────────────────────────────────────────
const wellKnown = express.Router();
wellKnown.get('/oauth-protected-resource', (req, res) => {
  res.json({
    resource: `${API}/api/mcp`,
    authorization_servers: [API],
    bearer_methods_supported: ['header'],
    resource_name: 'GenofX MCP',
  });
});
wellKnown.get('/oauth-authorization-server', (req, res) => {
  res.json({
    issuer: API,
    authorization_endpoint: `${DASH}/auth/mcp`,
    token_endpoint: `${API}/api/oauth/token`,
    registration_endpoint: `${API}/api/oauth/register`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
  });
});

// ─── CLI device flow ──────────────────────────────────────────────────────────
const cli = express.Router();
cli.use(express.json());

// 1. the CLI asks for a code and shows it to the user
cli.post('/device', async (req, res) => {
  await ensureTables();
  const deviceCode = crypto.randomBytes(32).toString('base64url');
  const code = userCode();
  const name = String(req.body?.client_name || 'GenofX CLI').slice(0, 80);
  await db.query(`INSERT INTO device_codes (device_hash, user_code, client_name, expires_at) VALUES ($1,$2,$3,NOW() + ($4 || ' seconds')::interval)`,
    [sha(deviceCode), code, name, String(DEVICE_TTL_S)]);
  res.json({
    device_code: deviceCode,
    user_code: code,
    verification_uri: `${DASH}/auth/cli`,
    verification_uri_complete: `${DASH}/auth/cli?code=${code}`,
    expires_in: DEVICE_TTL_S,
    interval: DEVICE_INTERVAL_S,
  });
});

// 2. the CLI polls until the user approves (RFC 8628 error names)
cli.post('/token', async (req, res) => {
  await ensureTables();
  const deviceCode = String(req.body?.device_code || '');
  if (!deviceCode) return oauthError(res, 'invalid_request', 'device_code is required');
  const r = await db.query(`SELECT * FROM device_codes WHERE device_hash=$1`, [sha(deviceCode)]);
  const row = r.rows[0];
  if (!row) return oauthError(res, 'invalid_grant', 'unknown device code');
  if (row.consumed) return oauthError(res, 'invalid_grant', 'this code was already used; run the login again');
  if (new Date(row.expires_at) < new Date()) return oauthError(res, 'expired_token', 'the code expired; run the login again');
  const since = row.last_poll_at ? Date.now() - new Date(row.last_poll_at).getTime() : Infinity;
  await db.query(`UPDATE device_codes SET last_poll_at=NOW() WHERE device_hash=$1`, [row.device_hash]);
  if (row.status === 'denied') return oauthError(res, 'access_denied', 'the sign-in was denied in the browser');
  if (row.status !== 'approved') {
    if (since < DEVICE_INTERVAL_S * 1000 * 0.8) return oauthError(res, 'slow_down', 'poll less often');
    return oauthError(res, 'authorization_pending', 'waiting for approval in the browser', 400);
  }
  // approved: mint once, mark consumed in the same step so a second poll cannot get another token
  const claimed = await db.query(`UPDATE device_codes SET consumed=TRUE WHERE device_hash=$1 AND consumed=FALSE RETURNING user_id, client_name`, [row.device_hash]);
  if (!claimed.rows[0]) return oauthError(res, 'invalid_grant', 'this code was already used');
  const t = await tokens.issue({ userId: claimed.rows[0].user_id, kind: 'cli', name: claimed.rows[0].client_name });
  res.json({ access_token: t.token, token_type: 'Bearer', expires_in: t.expiresAt ? Math.round((t.expiresAt - Date.now()) / 1000) : null });
});

// 3. the browser page reads the code (to show what is being approved)
cli.get('/code', requireAuth, async (req, res) => {
  await ensureTables();
  const c = normCode(req.query.user_code);
  const r = await db.query(`SELECT client_name, status, expires_at FROM device_codes WHERE user_code=$1`, [c]);
  if (!r.rows[0]) return res.status(404).json({ error: 'Unknown or expired code' });
  const row = r.rows[0];
  res.json({ client_name: row.client_name, status: row.status, expires_at: row.expires_at, expired: new Date(row.expires_at) < new Date() });
});

// 4. the signed-in user approves or denies
const decide = (status) => async (req, res) => {
  await ensureTables();
  const c = normCode(req.body?.user_code);
  const r = await db.query(
    `UPDATE device_codes SET status=$2, user_id=$3 WHERE user_code=$1 AND status='pending' AND expires_at > NOW() AND consumed=FALSE RETURNING client_name`,
    [c, status, String(req.user.sub || req.user.id)]);
  if (!r.rows[0]) return res.status(409).json({ error: 'This code is unknown, expired or already answered.' });
  res.json({ ok: true, status, client_name: r.rows[0].client_name });
};
cli.post('/approve', requireAuth, decide('approved'));
cli.post('/deny', requireAuth, decide('denied'));

// ─── long-lived tokens for the signed-in user (CI, scripts) ───────────────────
// Created from a signed-in session (`genofx auth token create`), or from the dashboard later. Shown once.
cli.post('/tokens', requireAuth, async (req, res) => {
  const days = Math.min(Math.max(Number(req.body?.days) || 90, 1), 365);
  const name = String(req.body?.name || 'CI token').slice(0, 80);
  const t = await tokens.issue({ userId: String(req.user.sub || req.user.id), kind: 'ci', name, days });
  res.status(201).json({ token: t.token, id: t.id, name, expires_at: t.expiresAt });
});
cli.get('/tokens', requireAuth, async (req, res) => {
  res.json({ tokens: await tokens.list(String(req.user.sub || req.user.id)) });
});
cli.delete('/tokens/:id', requireAuth, async (req, res) => {
  const ok = await tokens.revoke(String(req.user.sub || req.user.id), req.params.id);
  if (!ok) return res.status(404).json({ error: 'Token not found' });
  res.json({ ok: true });
});

// ─── MCP OAuth (authorization code + PKCE) ────────────────────────────────────
const oauth = express.Router();
oauth.use(express.json());
oauth.use(express.urlencoded({ extended: false }));

const redirectOk = (uri) => {
  try {
    const u = new URL(uri);
    if (u.protocol === 'https:') return true;
    // native clients listen on a loopback address
    return u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1');
  } catch { return false; }
};

// dynamic client registration (RFC 7591): public clients, no secret
oauth.post('/register', async (req, res) => {
  await ensureTables();
  const uris = Array.isArray(req.body?.redirect_uris) ? req.body.redirect_uris.map(String) : [];
  if (!uris.length || !uris.every(redirectOk)) return res.status(400).json({ error: 'invalid_redirect_uri', error_description: 'redirect_uris must be https or loopback http' });
  const name = String(req.body?.client_name || 'MCP client').slice(0, 80);
  const clientId = 'gfx_mcp_' + crypto.randomBytes(12).toString('base64url');
  await db.query(`INSERT INTO oauth_clients (client_id, client_name, redirect_uris) VALUES ($1,$2,$3)`, [clientId, name, JSON.stringify(uris)]);
  res.status(201).json({ client_id: clientId, client_name: name, redirect_uris: uris, token_endpoint_auth_method: 'none', grant_types: ['authorization_code'], response_types: ['code'] });
});

// the consent page reads the client's name
oauth.get('/client/:clientId', async (req, res) => {
  await ensureTables();
  const r = await db.query(`SELECT client_name, redirect_uris FROM oauth_clients WHERE client_id=$1`, [String(req.params.clientId)]);
  if (!r.rows[0]) return res.status(404).json({ error: 'unknown client' });
  res.json({ client_id: req.params.clientId, client_name: r.rows[0].client_name });
});

// the signed-in user allows: returns the URL to send the browser back to, with a one-time code
oauth.post('/authorize', requireAuth, async (req, res) => {
  await ensureTables();
  const { client_id: clientId, redirect_uri: redirectUri, code_challenge: challenge, code_challenge_method: method, state } = req.body || {};
  if (method !== 'S256' || !challenge) return res.status(400).json({ error: 'invalid_request', error_description: 'PKCE with S256 is required' });
  const c = await db.query(`SELECT redirect_uris FROM oauth_clients WHERE client_id=$1`, [String(clientId || '')]);
  if (!c.rows[0]) return res.status(400).json({ error: 'invalid_client' });
  if (!c.rows[0].redirect_uris.includes(redirectUri)) return res.status(400).json({ error: 'invalid_request', error_description: 'redirect_uri is not registered for this client' });
  const code = crypto.randomBytes(32).toString('base64url');
  await db.query(`INSERT INTO oauth_codes (code_hash, client_id, redirect_uri, code_challenge, user_id, expires_at)
                  VALUES ($1,$2,$3,$4,$5,NOW() + ($6 || ' seconds')::interval)`,
    [sha(code), clientId, redirectUri, String(challenge), String(req.user.sub || req.user.id), String(CODE_TTL_S)]);
  const u = new URL(redirectUri);
  u.searchParams.set('code', code);
  if (state) u.searchParams.set('state', String(state));
  res.json({ redirect_to: u.toString() });
});

// the client exchanges the code (PKCE verified) for a token
oauth.post('/token', async (req, res) => {
  await ensureTables();
  const b = req.body || {};
  if (b.grant_type !== 'authorization_code') return oauthError(res, 'unsupported_grant_type', 'only authorization_code is supported');
  const claimed = await db.query(
    `UPDATE oauth_codes SET used=TRUE WHERE code_hash=$1 AND used=FALSE AND expires_at > NOW()
     RETURNING client_id, redirect_uri, code_challenge, user_id`, [sha(String(b.code || ''))]);
  const row = claimed.rows[0];
  if (!row) return oauthError(res, 'invalid_grant', 'the code is unknown, used or expired');
  if (row.client_id !== b.client_id) return oauthError(res, 'invalid_grant', 'client mismatch');
  if (row.redirect_uri !== b.redirect_uri) return oauthError(res, 'invalid_grant', 'redirect_uri mismatch');
  const verifier = String(b.code_verifier || '');
  const expected = crypto.createHash('sha256').update(verifier).digest('base64url');
  if (!verifier || expected !== row.code_challenge) return oauthError(res, 'invalid_grant', 'PKCE verification failed');
  const c = await db.query(`SELECT client_name FROM oauth_clients WHERE client_id=$1`, [row.client_id]);
  const t = await tokens.issue({ userId: row.user_id, kind: 'mcp', name: c.rows[0]?.client_name || 'MCP client' });
  res.set('Cache-Control', 'no-store');
  res.json({ access_token: t.token, token_type: 'Bearer', expires_in: t.expiresAt ? Math.round((t.expiresAt - Date.now()) / 1000) : null });
});

module.exports = { wellKnown, cli, oauth, normCode };
