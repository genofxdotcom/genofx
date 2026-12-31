const { sendError } = require('../utils/sendError');
/**
 * GitLab Integration Routes — OAuth + project access for Build & Pages & Hosting.
 * Mirrors githubIntegrationRoutes. Connections stored in gitlab_connections.
 *
 * GET    /api/gitlab/auth        — Redirect to GitLab OAuth (user_id query or Bearer)
 * GET    /api/gitlab/callback    — Handle OAuth callback, store token
 * GET    /api/gitlab/status      — Primary connection (legacy shape)
 * GET    /api/gitlab/accounts    — List all connected GitLab accounts
 * POST   /api/gitlab/:id/default — Set default account
 * DELETE /api/gitlab/disconnect  — Soft-delete a connection (?account_id=)
 * GET    /api/gitlab/repos       — List the user's GitLab projects (normalized to repo shape)
 */
const express = require('express');
const router = express.Router();
const { requireAuth } = require('../middleware/auth');
const db = require('../config/db');
const { log } = require('../utils/logger');

const GITLAB_CLIENT_ID = process.env.GITLAB_CLIENT_ID || '';
const GITLAB_CLIENT_SECRET = process.env.GITLAB_CLIENT_SECRET || '';
const GITLAB_BASE = process.env.GITLAB_BASE_URL || 'https://gitlab.com';
const CALLBACK_URL = process.env.GITLAB_REDIRECT_URI || process.env.GITLAB_CALLBACK_URL || 'https://api.genofx.com/api/gitlab/callback';
const FRONTEND_URL = process.env.FRONTEND_URL || 'https://dash.genofx.com';
const SCOPES = 'api read_user read_repository';

/** Only same-origin dash paths (never an open redirect). */
function safeReturnTo(v) {
  if (typeof v !== 'string' || v.length > 300 || !v.startsWith('/') || v.startsWith('//') || v.includes('\\')) return null;
  try { const u = new URL(v, FRONTEND_URL); return u.origin === new URL(FRONTEND_URL).origin ? u.pathname + u.search : null; } catch { return null; }
}

// ─── GET /api/gitlab/auth ─────────────────────────────────────────────────────
router.get('/auth', async (req, res) => {
  let userId = req.query.user_id;
  if (!userId) {
    try {
      const authHeader = req.headers.authorization;
      if (authHeader) {
        const jwt = require('jsonwebtoken');
        const decoded = jwt.decode(authHeader.replace('Bearer ', ''));
        userId = decoded?.sub || decoded?.id;
      }
    } catch {}
  }
  if (!userId) return res.status(401).json({ error: 'user_id query param required' });
  if (!GITLAB_CLIENT_ID) return res.status(500).json({ error: 'GitLab OAuth not configured' });

  const state = Buffer.from(JSON.stringify({ userId, ts: Date.now(), returnTo: safeReturnTo(req.query.return_to) })).toString('base64url');
  const params = new URLSearchParams({
    client_id: GITLAB_CLIENT_ID,
    redirect_uri: CALLBACK_URL,
    response_type: 'code',
    scope: SCOPES,
    state,
  });
  res.redirect(`${GITLAB_BASE}/oauth/authorize?${params.toString()}`);
});

// ─── GET /api/gitlab/callback ─────────────────────────────────────────────────
router.get('/callback', async (req, res) => {
  const { code, state } = req.query;
  if (!code || !state) return res.redirect(`${FRONTEND_URL}/settings?error=gitlab_auth_failed`);

  let userId; let returnTo = null;
  try {
    const decoded = JSON.parse(Buffer.from(state, 'base64url').toString());
    userId = decoded.userId;
    returnTo = safeReturnTo(decoded.returnTo);
    if (Date.now() - decoded.ts > 10 * 60 * 1000) return res.redirect(`${FRONTEND_URL}/settings?error=gitlab_auth_expired`);
  } catch {
    return res.redirect(`${FRONTEND_URL}/settings?error=gitlab_auth_invalid`);
  }

  try {
    const tokenRes = await fetch(`${GITLAB_BASE}/oauth/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        client_id: GITLAB_CLIENT_ID,
        client_secret: GITLAB_CLIENT_SECRET,
        code,
        grant_type: 'authorization_code',
        redirect_uri: CALLBACK_URL,
      }),
    });
    const tokenData = await tokenRes.json();
    if (!tokenData.access_token) {
      log.error('[GitLab] Token exchange failed', { error: tokenData.error, description: tokenData.error_description });
      return res.redirect(`${FRONTEND_URL}/settings?error=gitlab_token_failed`);
    }

    const userRes = await fetch(`${GITLAB_BASE}/api/v4/user`, { headers: { Authorization: `Bearer ${tokenData.access_token}` } });
    const glUser = await userRes.json();

    const expiresAt = tokenData.expires_in ? new Date(Date.now() + tokenData.expires_in * 1000) : null;
    await db.query(
      `INSERT INTO gitlab_connections (user_id, gitlab_user_id, gitlab_username, access_token, refresh_token, scope, token_expires_at, connected_at, is_active, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,NOW(),true,NOW())`,
      [userId, String(glUser.id), glUser.username, tokenData.access_token, tokenData.refresh_token || null, tokenData.scope || SCOPES, expiresAt]
    );
    log.info('[GitLab] Connected', { userId, glUsername: glUser.username });
    res.redirect(returnTo ? `${FRONTEND_URL}${returnTo}${returnTo.includes('?') ? '&' : '?'}gitlab=connected` : `${FRONTEND_URL}/settings?gitlab=connected`);
  } catch (error) {
    log.error('[GitLab] Callback error', { error: error.message });
    res.redirect(`${FRONTEND_URL}/settings?error=gitlab_error`);
  }
});

// ─── GET /api/gitlab/status ───────────────────────────────────────────────────
router.get('/status', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  try {
    const r = await db.query(
      `SELECT gitlab_username, scope, connected_at FROM gitlab_connections WHERE user_id=$1 AND is_active=true ORDER BY is_default DESC, connected_at DESC LIMIT 1`,
      [userId]
    );
    if (!r.rows[0]) return res.json({ connected: false });
    res.json({ connected: true, username: r.rows[0].gitlab_username, connectedAt: r.rows[0].connected_at });
  } catch { res.json({ connected: false }); }
});

// ─── GET /api/gitlab/accounts ─────────────────────────────────────────────────
router.get('/accounts', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  try {
    const r = await db.query(
      `SELECT id, gitlab_username as username, gitlab_user_id, scope, connected_at, is_default
       FROM gitlab_connections WHERE user_id=$1 AND is_active=true ORDER BY is_default DESC, connected_at DESC`,
      [userId]
    );
    res.json({ accounts: r.rows });
  } catch (e) {
    if (e.code === '42P01') return res.json({ accounts: [] });
    sendError(res, e, 'gitlabIntegrationRoutes');
  }
});

// ─── POST /api/gitlab/:id/default ─────────────────────────────────────────────
router.post('/:id/default', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  try {
    await db.query(`UPDATE gitlab_connections SET is_default=false WHERE user_id=$1`, [userId]);
    await db.query(`UPDATE gitlab_connections SET is_default=true, updated_at=NOW() WHERE id=$1 AND user_id=$2`, [req.params.id, userId]);
    res.json({ default: true, accountId: req.params.id });
  } catch (e) { sendError(res, e, 'gitlabIntegrationRoutes'); }
});

// ─── DELETE /api/gitlab/disconnect ────────────────────────────────────────────
// Revoke the token at GitLab, best effort (see the GitHub route): reconnecting then shows the sign-in page.
async function revokeGitlabToken(accessToken) {
  if (!accessToken || !GITLAB_CLIENT_ID || !GITLAB_CLIENT_SECRET) return;
  await fetch('https://gitlab.com/oauth/revoke', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: GITLAB_CLIENT_ID, client_secret: GITLAB_CLIENT_SECRET, token: accessToken }).toString(),
  }).catch(() => {});
}

router.delete('/disconnect', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  const accountId = req.query.account_id;
  try {
    const victims = await db.query(
      accountId ? `SELECT access_token FROM gitlab_connections WHERE id = $1 AND user_id = $2` : `SELECT access_token FROM gitlab_connections WHERE user_id = $1 AND is_default = true`,
      accountId ? [accountId, userId] : [userId]);
    for (const v of victims.rows) await revokeGitlabToken(v.access_token);
    if (accountId) await db.query(`UPDATE gitlab_connections SET is_active=false, updated_at=NOW() WHERE id=$1 AND user_id=$2`, [accountId, userId]);
    else await db.query(`UPDATE gitlab_connections SET is_active=false, updated_at=NOW() WHERE user_id=$1 AND is_default=true`, [userId]);
    res.json({ disconnected: true });
  } catch (e) { sendError(res, e, 'gitlabIntegrationRoutes'); }
});

// ─── GET /api/gitlab/repos — list user's projects, normalized to the repo shape ─
router.get('/repos', requireAuth, async (req, res) => {
  // Legacy shape, now a thin wrapper over the shared index (services/gitRepoService.js): same fixes for every
  // old caller — parallel paging, retry, token refresh, no silent truncation, and NEVER a 401 for a provider
  // token problem (the dash reads 401 as "GenofX session expired") or a wipe of all the user's connections.
  const userId = req.user.sub || req.user.id;
  const { listRepos, GitError } = require('../services/gitRepoService');
  try {
    const out = await listRepos({ userId, provider: 'gitlab', accountId: req.query.account_id, offset: 0, limit: 5000 });
    res.json({ provider: 'gitlab', repos: out.repos, total: out.total, partial: out.partial });
  } catch (e) {
    if (e instanceof GitError) {
      const status = { not_connected: 404, reconnect_required: 424, forbidden: 424, token_invalid: 424, rate_limited: 429, upstream: 502 }[e.code] || 502;
      return res.status(status).json({ error: e.message, code: e.code });
    }
    sendError(res, e, 'gitlabIntegrationRoutes');
  }
});

module.exports = router;
