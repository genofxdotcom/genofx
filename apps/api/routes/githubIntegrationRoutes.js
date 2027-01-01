const { sendError } = require('../utils/sendError');
/**
 * GitHub Integration Routes — OAuth + repo access for Build & Pages
 *
 * GET  /api/github/auth          — Redirect to GitHub OAuth
 * GET  /api/github/callback      — Handle OAuth callback, store token
 * GET  /api/github/repos         — List user's repos (for project selection)
 * GET  /api/github/repos/:owner/:repo/branches — List branches
 * GET  /api/github/status        — Check if user has connected GitHub
 * DELETE /api/github/disconnect   — Remove GitHub connection
 */

const express = require('express');
const router = express.Router();
const { requireAuth } = require('../middleware/auth');
const db = require('../config/db');
const { INFRA } = require('../config/plans');
const { log } = require('../utils/logger');

const GITHUB_CLIENT_ID = INFRA.github_client_id;
const GITHUB_CLIENT_SECRET = process.env.GITHUB_CLIENT_SECRET || '';
const CALLBACK_URL = process.env.GITHUB_CALLBACK_URL || 'https://api.genofx.com/api/github/callback';
const FRONTEND_URL = process.env.FRONTEND_URL || 'https://dash.genofx.com';

/** Only same-origin dash paths (never an open redirect). Lets "Connect GitHub" return you to where you were. */
function safeReturnTo(v) {
  if (typeof v !== 'string' || v.length > 300 || !v.startsWith('/') || v.startsWith('//') || v.includes('\\')) return null;
  try { const u = new URL(v, FRONTEND_URL); return u.origin === new URL(FRONTEND_URL).origin ? u.pathname + u.search : null; } catch { return null; }
}

/**
 * GET /api/github/auth — Initiate GitHub OAuth flow
 * Redirects user to GitHub authorization page
 * Note: Called from frontend as a link (window.location), so we get userId from query param
 */
router.get('/auth', async (req, res) => {
  // Get userId from query param (frontend passes it) or from auth header
  let userId = req.query.user_id;
  if (!userId) {
    try {
      const { requireAuth } = require('../middleware/auth');
      // Try to extract from auth header if present
      const authHeader = req.headers.authorization;
      if (authHeader) {
        const jwt = require('jsonwebtoken');
        const token = authHeader.replace('Bearer ', '');
        const decoded = jwt.decode(token);
        userId = decoded?.sub || decoded?.id;
      }
    } catch {}
  }
  if (!userId) return res.status(401).json({ error: 'user_id query param required' });

  const state = Buffer.from(JSON.stringify({ userId, ts: Date.now(), returnTo: safeReturnTo(req.query.return_to) })).toString('base64url');
  const params = new URLSearchParams({
    client_id: GITHUB_CLIENT_ID,
    redirect_uri: CALLBACK_URL,
    // OAuth-App scopes (ignored by a GitHub App, which uses configured permissions):
    // repo = create/read/write repos, workflow = write .github/workflows/*, read:user = profile,
    scope: 'repo workflow read:user',
    state,
  });
  res.redirect(`https://github.com/login/oauth/authorize?${params.toString()}`);
});

/**
 * GET /api/github/callback — Handle OAuth callback
 * Exchanges code for access token, stores in DB
 */
router.get('/callback', async (req, res) => {
  const { code, state } = req.query;

  if (!code || !state) {
    return res.redirect(`${FRONTEND_URL}/settings?error=github_auth_failed`);
  }

  let userId; let returnTo = null;
  try {
    const decoded = JSON.parse(Buffer.from(state, 'base64url').toString());
    userId = decoded.userId;
    returnTo = safeReturnTo(decoded.returnTo);
    // Reject if state is older than 10 minutes
    if (Date.now() - decoded.ts > 10 * 60 * 1000) {
      return res.redirect(`${FRONTEND_URL}/settings?error=github_auth_expired`);
    }
  } catch {
    return res.redirect(`${FRONTEND_URL}/settings?error=github_auth_invalid`);
  }

  try {
    // Exchange code for access token
    const tokenRes = await fetch('https://github.com/login/oauth/access_token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
      body: JSON.stringify({
        client_id: GITHUB_CLIENT_ID,
        client_secret: GITHUB_CLIENT_SECRET,
        code,
        redirect_uri: CALLBACK_URL,
      }),
    });

    const tokenData = await tokenRes.json();
    if (!tokenData.access_token) {
      log.error('[GitHub] Token exchange failed', { error: tokenData.error, description: tokenData.error_description, error_uri: tokenData.error_uri });
      return res.redirect(`${FRONTEND_URL}/settings?error=github_token_failed&detail=${encodeURIComponent(tokenData.error_description || tokenData.error || 'unknown')}`);
    }

    // Get GitHub user info
    const userRes = await fetch('https://api.github.com/user', {
      headers: { Authorization: `Bearer ${tokenData.access_token}`, 'User-Agent': 'GenofX' },
    });
    const ghUser = await userRes.json();

    // GitHub App user tokens expire (8h) and come with a single-use refresh token — KEEP them, or the
    // connection silently dies and every repo call returns "Bad credentials" (the old "zero repos" bug).
    const expiresAt = tokenData.expires_in ? new Date(Date.now() + tokenData.expires_in * 1000) : null;
    const refreshExpiresAt = tokenData.refresh_token_expires_in ? new Date(Date.now() + tokenData.refresh_token_expires_in * 1000) : null;
    // Upsert per (user, github account): reconnecting UPDATES the row instead of piling up duplicate "accounts".
    const upd = await db.query(
      `UPDATE github_connections SET github_username=$3, access_token=$4, refresh_token=$5, token_expires_at=$6, refresh_token_expires_at=$7,
              scope=$8, is_active=true, updated_at=NOW()
        WHERE user_id=$1 AND github_user_id=$2 RETURNING id`,
      [userId, String(ghUser.id), ghUser.login, tokenData.access_token, tokenData.refresh_token || null, expiresAt, refreshExpiresAt, tokenData.scope || 'repo']);
    if (!upd.rows[0]) {
      await db.query(
        `INSERT INTO github_connections (user_id, github_user_id, github_username, access_token, refresh_token, token_expires_at, refresh_token_expires_at, scope, connected_at, is_active, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW(), true, NOW())`,
        [userId, String(ghUser.id), ghUser.login, tokenData.access_token, tokenData.refresh_token || null, expiresAt, refreshExpiresAt, tokenData.scope || 'repo']
      );
    }
    // forget any stale cached repo index for this user's connections
    try { require('../services/gitRepoService')._resetForTests(); } catch {}

    log.info('[GitHub] Connected', { userId, ghUsername: ghUser.login });

    // Auto-add deploy webhook to user's repos that match their sites
    try {
      await autoSetupWebhooks(tokenData.access_token, ghUser.login, userId);
    } catch (e) { log.warn('[GitHub] Auto-webhook setup failed', { error: e.message }); }

    res.redirect(returnTo ? `${FRONTEND_URL}${returnTo}${returnTo.includes('?') ? '&' : '?'}github=connected` : `${FRONTEND_URL}/settings?github=connected`);
  } catch (error) {
    log.error('[GitHub] Callback error', { error: error.message });
    res.redirect(`${FRONTEND_URL}/settings?error=github_error`);
  }
});

/**
 * GET /api/github/status — LEGACY. Returns primary account for backward compat.
 */
router.get('/status', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  try {
    const r = await db.query(
      `SELECT github_username, scope, connected_at FROM github_connections WHERE user_id = $1 AND is_active = true ORDER BY is_default DESC, connected_at DESC LIMIT 1`,
      [userId]
    );
    if (!r.rows[0]) return res.json({ connected: false });
    res.json({ connected: true, username: r.rows[0].github_username, connectedAt: r.rows[0].connected_at });
  } catch {
    res.json({ connected: false });
  }
});

/**
 * GET /api/github/accounts — List ALL connected GitHub accounts.
 * No account limit. Users can connect unlimited GitHub accounts.
 */
router.get('/accounts', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  try {
    const r = await db.query(
      `SELECT id, github_username as username, github_user_id, scope, connected_at, is_default
       FROM github_connections WHERE user_id = $1 AND is_active = true
       ORDER BY is_default DESC, connected_at DESC`,
      [userId]
    );
    res.json({ accounts: r.rows });
  } catch (e) {
    sendError(res, e, 'githubIntegrationRoutes');
  }
});

/**
 * POST /api/github/:id/default — Set account as default.
 */
router.post('/:id/default', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  const accountId = req.params.id;
  try {
    await db.query(`UPDATE github_connections SET is_default = false WHERE user_id = $1`, [userId]);
    await db.query(`UPDATE github_connections SET is_default = true, updated_at = NOW() WHERE id = $1 AND user_id = $2`, [accountId, userId]);
    res.json({ default: true, accountId });
  } catch (e) {
    sendError(res, e, 'githubIntegrationRoutes');
  }
});

/**
 * DELETE /api/github/disconnect — Soft-delete a GitHub connection.
 * Query param: ?account_id=uuid (optional, defaults to primary)
 */
// Revoke the token at GitHub, best effort: without it GitHub keeps the authorization, and "connect again" goes straight
// back to the old account instead of the sign-in page.
async function revokeGithubToken(accessToken) {
  if (!accessToken || !GITHUB_CLIENT_ID || !GITHUB_CLIENT_SECRET) return;
  await fetch(`https://api.github.com/applications/${GITHUB_CLIENT_ID}/token`, {
    method: 'DELETE',
    headers: { Authorization: 'Basic ' + Buffer.from(GITHUB_CLIENT_ID + ':' + GITHUB_CLIENT_SECRET).toString('base64'), Accept: 'application/vnd.github+json', 'Content-Type': 'application/json', 'User-Agent': 'GenofX' },
    body: JSON.stringify({ access_token: accessToken }),
  }).catch(() => {});
}

router.delete('/disconnect', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  const accountId = req.query.account_id;
  try {
    const victims = await db.query(
      accountId ? `SELECT access_token FROM github_connections WHERE id = $1 AND user_id = $2` : `SELECT access_token FROM github_connections WHERE user_id = $1 AND is_default = true`,
      accountId ? [accountId, userId] : [userId]);
    for (const v of victims.rows) await revokeGithubToken(v.access_token);
    if (accountId) {
      await db.query(`UPDATE github_connections SET is_active = false, updated_at = NOW() WHERE id = $1 AND user_id = $2`, [accountId, userId]);
    } else {
      await db.query(`UPDATE github_connections SET is_active = false, updated_at = NOW() WHERE user_id = $1 AND is_default = true`, [userId]);
    }
    res.json({ disconnected: true });
  } catch (e) {
    sendError(res, e, 'githubIntegrationRoutes');
  }
});

/**
 * GET /api/github/repos — List ALL of the user's repos (auto-paginates).
 * Fetches every page (capped at 500 repos / 5 pages of 100) so users with many
 * repos see everything, not just the 50 most-recent. Frontend does the searching.
 */
router.get('/repos', requireAuth, async (req, res) => {
  // Legacy shape, now a thin wrapper over the shared index (services/gitRepoService.js): same fixes for every
  // old caller — parallel paging, retry, token refresh, no silent truncation, and NEVER a 401 for a provider
  // token problem (the dash reads 401 as "GenofX session expired") or a wipe of all the user's connections.
  const userId = req.user.sub || req.user.id;
  const { listRepos, GitError } = require('../services/gitRepoService');
  try {
    const out = await listRepos({ userId, provider: 'github', accountId: req.query.account_id, offset: 0, limit: 5000 });
    res.json({ repos: out.repos, total: out.total, partial: out.partial });
  } catch (e) {
    if (e instanceof GitError) {
      const status = { not_connected: 404, reconnect_required: 424, forbidden: 424, token_invalid: 424, rate_limited: 429, upstream: 502 }[e.code] || 502;
      return res.status(status).json({ error: e.message, code: e.code });
    }
    sendError(res, e, 'githubIntegrationRoutes');
  }
});

/**
 * GET /api/github/repos/:owner/:repo/branches — List branches
 */
router.get('/repos/:owner/:repo/branches', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  const { owner, repo } = req.params;

  try {
    const conn = await db.query(`SELECT access_token FROM github_connections WHERE user_id = $1 AND is_active=true ORDER BY is_default DESC, connected_at DESC LIMIT 1`, [userId]);
    if (!conn.rows[0]) return res.status(403).json({ error: 'GitHub not connected' });

    const ghRes = await fetch(`https://api.github.com/repos/${owner}/${repo}/branches?per_page=100`, {
      headers: { Authorization: `Bearer ${conn.rows[0].access_token}`, 'User-Agent': 'GenofX' },
    });

    if (!ghRes.ok) return res.status(ghRes.status).json({ error: 'GitHub API error' });
    const branches = await ghRes.json();
    res.json({ branches: branches.map((b) => ({ name: b.name, protected: b.protected })) });
  } catch (e) {
    sendError(res, e, 'githubIntegrationRoutes');
  }
});

// ─── Auto-setup webhooks on user's repos after OAuth connect ─────────────────

/**
 * GET /api/github/repos/:owner/:repo/detect-framework — Auto-detect build settings from package.json
 */
router.get('/repos/:owner/:repo/detect-framework', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  const { owner, repo } = req.params;
  // monorepo: the folder of the site (for example apps/site). Detection reads that folder's package.json and functions/.
  const rootDir = String(req.query.rootDir || '').replace(/^\/+|\/+$/g, '').replace(/\.\.(\/|$)/g, '');
  const prefix = rootDir ? `${rootDir}/` : '';

  try {
    const conn = await db.query(`SELECT access_token FROM github_connections WHERE user_id = $1 AND is_active=true ORDER BY is_default DESC, connected_at DESC LIMIT 1`, [userId]);
    if (!conn.rows[0]) return res.status(403).json({ error: 'GitHub not connected' });
    const ghHeaders = { Authorization: `Bearer ${conn.rows[0].access_token}`, 'User-Agent': 'GenofX' };

    // Does the folder contain a functions/ directory with code in it? (Pages functions, served as /api/*)
    let functionFiles = [];
    const fnRes = await fetch(`https://api.github.com/repos/${owner}/${repo}/contents/${prefix}functions`, { headers: ghHeaders });
    if (fnRes.ok) {
      const list = await fnRes.json().catch(() => []);
      if (Array.isArray(list)) functionFiles = list.filter((f) => f.type === 'file' && /\.(m?js|ts)$/.test(f.name) && !f.name.startsWith('_')).map((f) => f.name);
    }

    // Fetch package.json from the repo
    const ghRes = await fetch(`https://api.github.com/repos/${owner}/${repo}/contents/${prefix}package.json`, {
      headers: { ...ghHeaders, 'Accept': 'application/vnd.github.v3.raw' },
    });

    if (!ghRes.ok) {
      // No package.json — assume static site
      return res.json({ buildCommand: '', outputDir: '.', framework: 'static', functions: functionFiles, rootDir });
    }

    const pkgJson = await ghRes.json();
    const { framework, buildCommand, outputDir } = require('../services/frameworkDetect').detectFromPackage(pkgJson);

    // Get default branch
    const repoRes = await fetch(`https://api.github.com/repos/${owner}/${repo}`, {
      headers: { Authorization: `Bearer ${conn.rows[0].access_token}`, 'User-Agent': 'GenofX' },
    });
    let branch = 'main';
    if (repoRes.ok) {
      const repoData = await repoRes.json();
      branch = repoData.default_branch || 'main';
    }

    res.json({ framework, buildCommand, outputDir, branch, functions: functionFiles, rootDir });
  } catch (e) {
    sendError(res, e, 'githubIntegrationRoutes');
  }
});

async function autoSetupWebhooks(accessToken, ghUsername, userId) {
  const webhookUrl = 'https://api.genofx.com/api/github/webhook';

  // Get user's sites that have a git_repo set
  const sites = await db.query(`SELECT git_repo FROM user_sites WHERE user_id = $1 AND git_repo IS NOT NULL`, [userId]);

  for (const site of sites.rows) {
    const repo = site.git_repo; // format: "owner/repo"
    if (!repo) continue;

    try {
      // Check if webhook already exists
      const existingRes = await fetch(`https://api.github.com/repos/${repo}/hooks`, {
        headers: { Authorization: `Bearer ${accessToken}`, 'User-Agent': 'GenofX', Accept: 'application/vnd.github.v3+json' },
      });
      if (existingRes.ok) {
        const hooks = await existingRes.json();
        const alreadyExists = hooks.some(h => h.config?.url === webhookUrl);
        if (alreadyExists) continue;
      }

      // Create webhook
      await fetch(`https://api.github.com/repos/${repo}/hooks`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}`, 'User-Agent': 'GenofX', 'Content-Type': 'application/json', Accept: 'application/vnd.github.v3+json' },
        body: JSON.stringify({
          name: 'web',
          active: true,
          events: ['workflow_run', 'push'],
          config: { url: webhookUrl, content_type: 'json', insecure_ssl: '0' },
        }),
      });
      log.info(`[GitHub] Webhook added to ${repo}`);
    } catch (e) {
      log.warn(`[GitHub] Failed to add webhook to ${repo}`, { error: e.message });
    }
  }
}

// ─── GitHub Webhook — receives workflow_run events for deploy status ──────────
router.post('/webhook', async (req, res) => {
  const event = req.headers['x-github-event'];
  const payload = req.body;

  // Only process workflow_run events
  if (event !== 'workflow_run') {
    return res.json({ ignored: true, event });
  }

  const { action, workflow_run } = payload;
  if (!workflow_run) return res.json({ ignored: true });

  // We only care about completed runs
  const status = action === 'completed' ? workflow_run.conclusion : action; // queued, in_progress, completed
  const repoFullName = payload.repository?.full_name;
  const commitSha = workflow_run.head_sha;
  const branch = workflow_run.head_branch;
  const runUrl = workflow_run.html_url;

  try {
    // Find the site linked to this repo
    const siteResult = await db.query(
      `SELECT id, user_id, slug FROM user_sites WHERE git_repo = $1 LIMIT 1`,
      [repoFullName]
    );

    if (!siteResult.rows[0]) {
      // Try matching by repo name
      const repoName = repoFullName?.split('/')[1];
      const fallback = await db.query(
        `SELECT id, user_id, slug FROM user_sites WHERE slug = $1 OR name = $1 LIMIT 1`,
        [repoName]
      );
      if (!fallback.rows[0]) return res.json({ ignored: true, reason: 'no matching site' });
      siteResult.rows[0] = fallback.rows[0];
    }

    const site = siteResult.rows[0];

    // Upsert deploy record
    await db.query(
      `INSERT INTO site_deployments (site_id, user_id, status, commit_sha, branch, source, github_run_url, created_at)
       VALUES ($1, $2, $3, $4, $5, 'github', $6, NOW())
       ON CONFLICT (site_id, commit_sha) DO UPDATE SET status = $3, github_run_url = $6, updated_at = NOW()`,
      [site.id, site.user_id, status, commitSha, branch, runUrl]
    );

    // If successful deploy, update site status
    if (status === 'success') {
      await db.query(`UPDATE user_sites SET status = 'active', last_deployed_at = NOW() WHERE id = $1`, [site.id]);
    } else if (status === 'failure') {
      await db.query(`UPDATE user_sites SET status = 'deploy_failed' WHERE id = $1`, [site.id]);
    }

    res.json({ processed: true, site_id: site.id, status });
  } catch (e) {
    // Create table if it doesn't exist
    if (e.code === '42P01') {
      try {
        await db.query(`
          CREATE TABLE IF NOT EXISTS site_deployments (
            id SERIAL PRIMARY KEY,
            site_id TEXT NOT NULL,
            user_id TEXT,
            status TEXT DEFAULT 'queued',
            commit_sha TEXT,
            branch TEXT DEFAULT 'main',
            source TEXT DEFAULT 'github',
            github_run_url TEXT,
            files_uploaded INT DEFAULT 0,
            size_bytes BIGINT DEFAULT 0,
            error TEXT,
            created_at TIMESTAMPTZ DEFAULT NOW(),
            updated_at TIMESTAMPTZ DEFAULT NOW(),
            completed_at TIMESTAMPTZ,
            UNIQUE(site_id, commit_sha)
          )
        `);
      } catch {}
    }
    res.json({ error: e.message });
  }
});

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// GHA Workflow Injection — inject deploy workflow into user's repo
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * POST /api/github/inject-workflow — Create .github/workflows/genofx-deploy.yml in a repo
 * Body: { owner, repo, type: 'pages' | 'function', buildCommand?, outputDir?, branch? }
 */
router.post('/inject-workflow', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  const { owner, repo, type, framework, isStatic, buildCommand, outputDir, branch } = req.body;

  if (!owner || !repo) return res.status(400).json({ error: 'owner and repo are required' });

  try {
    const conn = await db.query(`SELECT access_token FROM github_connections WHERE user_id = $1 AND is_active=true ORDER BY is_default DESC, connected_at DESC LIMIT 1`, [userId]);
    if (!conn.rows[0]) return res.status(403).json({ error: 'GitHub not connected' });

    const accessToken = conn.rows[0].access_token;
    const deployBranch = branch || 'main';

    // Deploy token MUST be a real GenofX service JWT — the deploy-from-github
    // receivers verify it via localAuthService.verifyAccessToken. A random hex
    // string (the old behavior) would fail JWT verification and break deploys.
    const jwt = require('jsonwebtoken');
    const jwtSecret = require('../utils/requireSecret').getAuthJwtSecret();
    const deployToken = jwt.sign(
      { sub: userId, scope: 'repo_deploy', repo: `${owner}/${repo}`, type: 'service' },
      jwtSecret,
      { expiresIn: '365d' }
    );

    // Store deploy token in DB (best-effort — table may not exist)
    try {
      await db.query(
        `INSERT INTO deploy_tokens (user_id, repo, token, type, created_at)
         VALUES ($1, $2, $3, $4, NOW())
         ON CONFLICT (user_id, repo) DO UPDATE SET token = $3, updated_at = NOW()`,
        [userId, `${owner}/${repo}`, deployToken, type || 'pages']
      );
    } catch (e) { log.warn('[GitHub] deploy_tokens store failed', { error: e.message }); }

    // Generate workflow YAML
    const workflowYaml = generateWorkflowYaml({
      type: type || 'pages',
      framework,
      isStatic,
      buildCommand,     // let generateWorkflowYaml pick the framework default when unset
      outputDir,        // ditto
      branch: deployBranch,
    });

    // Create .github/workflows/genofx-deploy.yml via GitHub Contents API
    const filePath = '.github/workflows/genofx-deploy.yml';
    const content = Buffer.from(workflowYaml).toString('base64');

    // Check if file already exists (to get its sha for update)
    let existingSha = null;
    const checkRes = await fetch(`https://api.github.com/repos/${owner}/${repo}/contents/${filePath}?ref=${deployBranch}`, {
      headers: { Authorization: `Bearer ${accessToken}`, 'User-Agent': 'GenofX' },
    });
    if (checkRes.ok) {
      const existing = await checkRes.json();
      existingSha = existing.sha;
    }

    // Create or update the file
    const createBody = {
      message: 'Add GenofX deploy workflow',
      content,
      branch: deployBranch,
      ...(existingSha ? { sha: existingSha } : {}),
    };

    const createRes = await fetch(`https://api.github.com/repos/${owner}/${repo}/contents/${filePath}`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${accessToken}`, 'User-Agent': 'GenofX', 'Content-Type': 'application/json' },
      body: JSON.stringify(createBody),
    });

    if (!createRes.ok) {
      const err = await createRes.json();
      return res.status(createRes.status).json({ error: 'Failed to create workflow file', detail: err.message });
    }

    // Store deploy token as a repo secret via GitHub API
    try {
      await setRepoSecret(accessToken, owner, repo, 'GENOFX_DEPLOY_TOKEN', deployToken);
    } catch (secretErr) {
      log.warn('[GitHub] Failed to set repo secret', { error: secretErr.message });
      // Non-fatal — user can set it manually
    }

    log.info('[GitHub] Workflow injected', { userId, repo: `${owner}/${repo}`, type });
    res.json({ success: true, workflowPath: filePath, branch: deployBranch });
  } catch (e) {
    sendError(res, e, 'githubIntegrationRoutes');
  }
});

/**
 * POST /api/github/push-project — Push an AI project's file_tree to a NEW GitHub
 * repo owned by the user, then inject the GenofX deploy workflow so every push
 * builds + deploys via the user's own GitHub Actions.
 * Body: { projectId, repoName?, private? }
 */
router.post('/push-project', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  const { projectId } = req.body;
  if (!projectId) return res.status(400).json({ error: 'projectId required' });

  try {
    const conn = await db.query(`SELECT access_token, github_username FROM github_connections WHERE user_id = $1 AND is_active=true ORDER BY is_default DESC, connected_at DESC LIMIT 1`, [userId]);
    if (!conn.rows[0]) return res.status(403).json({ error: 'GitHub not connected. Connect GitHub first.' });
    const accessToken = conn.rows[0].access_token;

    const proj = await db.query(`SELECT id, name, type, file_tree FROM ai_projects WHERE id=$1 AND user_id=$2`, [projectId, userId]);
    if (!proj.rows[0]) return res.status(404).json({ error: 'Project not found' });
    const project = proj.rows[0];

    // Flatten file_tree (FLAT map path->content, but handle nested defensively)
    const files = [];
    (function flatten(obj, prefix = '') {
      for (const [key, value] of Object.entries(obj || {})) {
        if (typeof value === 'string') files.push({ path: prefix + key, content: value });
        else if (value && typeof value === 'object') flatten(value, prefix + key + '/');
      }
    })(project.file_tree || {});
    if (files.length === 0) return res.status(400).json({ error: 'Project has no files to push. Build something first.' });

    const repoName = (req.body.repoName || project.name || `genofx-${projectId.slice(0, 8)}`)
      .toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 90) || `genofx-${projectId.slice(0, 8)}`;

    // 1. Create the repo (idempotent-ish: if it exists, 422 → reuse it)
    const ghHeaders = { Authorization: `Bearer ${accessToken}`, 'User-Agent': 'GenofX', 'Content-Type': 'application/json', Accept: 'application/vnd.github+json' };
    const createRepoRes = await fetch('https://api.github.com/user/repos', {
      method: 'POST', headers: ghHeaders,
      body: JSON.stringify({ name: repoName, private: req.body.private !== false, auto_init: true, description: `GenofX project: ${project.name}` }),
    });
    let repoData = await createRepoRes.json();
    if (!createRepoRes.ok && createRepoRes.status !== 422) {
      // "Resource not accessible by integration" = the connected GitHub App lacks
      // the Administration:write permission (repo creation) or isn't installed on
      // this account. Surface an actionable message instead of the opaque GitHub one.
      const raw = repoData.message || '';
      if (/not accessible by integration/i.test(raw) || createRepoRes.status === 403) {
        return res.status(403).json({
          error: 'GitHub app is missing repo-create permission',
          detail: 'The GenofX GitHub App needs "Administration: Read & write" (create repos), "Contents: Read & write", "Workflows: Write", and "Secrets: Read & write", and must be installed on your account. Re-authorize GitHub after the app permissions are updated.',
          github: raw,
        });
      }
      return res.status(createRepoRes.status).json({ error: 'Failed to create repo', detail: raw });
    }
    const owner = conn.rows[0].github_username;
    // If 422 (already exists), fetch it
    if (createRepoRes.status === 422) {
      const getRes = await fetch(`https://api.github.com/repos/${owner}/${repoName}`, { headers: ghHeaders });
      repoData = await getRes.json();
    }
    const defaultBranch = repoData.default_branch || 'main';

    // 2. Push ALL files in ONE commit via the Git Data (Trees) API.
    //    Previously this PUT each file via the Contents API = one commit PER file
    //    (up to 300 noisy commits). Now: create blobs → one tree → one commit →
    //    move the branch ref. Clean history, atomic, far fewer API calls.
    const ghJson = async (url, opts) => {
      const r = await fetch(url, { ...opts, headers: ghHeaders });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(`${opts?.method || 'GET'} ${url.split('github.com')[1]} → ${r.status} ${j.message || ''}`);
      return j;
    };
    const commitMessage = (req.body.message || `GenofX: sync ${project.name}`).slice(0, 200);
    // GenofX is the author + committer so the platform's name shows on the repo's commit
    // history (the build was done by GenofX). Used by both the Trees path and the fallback.
    const genofxIdentity = {
      name: 'GenofX',
      email: process.env.GENOFX_GIT_EMAIL || 'bot@genofx.com',
      date: new Date().toISOString(),
    };
    try {
      // Base commit the branch currently points at (auto_init gave us one).
      const ref = await ghJson(`https://api.github.com/repos/${owner}/${repoName}/git/ref/heads/${defaultBranch}`);
      const baseCommitSha = ref.object.sha;
      const baseCommit = await ghJson(`https://api.github.com/repos/${owner}/${repoName}/git/commits/${baseCommitSha}`);
      const baseTreeSha = baseCommit.tree.sha;

      // One blob per file (base64 to safely carry binary/large content).
      const treeItems = [];
      for (const f of files.slice(0, 1000)) {
        const cleanPath = f.path.replace(/^\/+/, '');
        const blob = await ghJson(`https://api.github.com/repos/${owner}/${repoName}/git/blobs`, {
          method: 'POST',
          body: JSON.stringify({ content: Buffer.from(f.content, 'utf8').toString('base64'), encoding: 'base64' }),
        });
        treeItems.push({ path: cleanPath, mode: '100644', type: 'blob', sha: blob.sha });
      }

      // One tree (based on the existing tree so untouched files are preserved).
      const tree = await ghJson(`https://api.github.com/repos/${owner}/${repoName}/git/trees`, {
        method: 'POST',
        body: JSON.stringify({ base_tree: baseTreeSha, tree: treeItems }),
      });

      // One commit, then move the branch ref to it. GenofX is the author + committer so the
      // platform's name shows on the repo's commit history (the build was done by GenofX).
      const commit = await ghJson(`https://api.github.com/repos/${owner}/${repoName}/git/commits`, {
        method: 'POST',
        body: JSON.stringify({ message: commitMessage, tree: tree.sha, parents: [baseCommitSha], author: genofxIdentity, committer: genofxIdentity }),
      });
      await ghJson(`https://api.github.com/repos/${owner}/${repoName}/git/refs/heads/${defaultBranch}`, {
        method: 'PATCH',
        body: JSON.stringify({ sha: commit.sha, force: false }),
      });
      log.info('[GitHub] push-project single-commit', { repo: repoName, files: treeItems.length, commit: commit.sha.slice(0, 7) });
    } catch (e) {
      // Fallback: if the Git Data API path fails (rare perms edge case), fall back
      // to the Contents API per-file so the push still succeeds.
      log.warn('[GitHub] Trees API push failed, falling back to Contents API', { error: e.message });
      for (const f of files.slice(0, 300)) {
        const cleanPath = f.path.replace(/^\/+/, '');
        let sha = null;
        const check = await fetch(`https://api.github.com/repos/${owner}/${repoName}/contents/${encodeURIComponent(cleanPath)}?ref=${defaultBranch}`, { headers: ghHeaders });
        if (check.ok) { const ex = await check.json(); sha = ex.sha; }
        await fetch(`https://api.github.com/repos/${owner}/${repoName}/contents/${encodeURIComponent(cleanPath)}`, {
          method: 'PUT', headers: ghHeaders,
          body: JSON.stringify({ message: `Add ${cleanPath}`, content: Buffer.from(f.content, 'utf8').toString('base64'), branch: defaultBranch, author: genofxIdentity, committer: genofxIdentity, ...(sha ? { sha } : {}) }),
        });
      }
    }

    // 3. Inject the deploy workflow (pages for site/app, function for api/agent).
    const deployType = ['api', 'agent'].includes(project.type) ? 'function' : 'pages';
    // Static if there's no package.json (no build step); else infer framework from deps.
    const hasPkg = files.some((f) => f.path.replace(/^\/+/, '') === 'package.json');
    let framework = 'static';
    if (hasPkg) {
      const pkg = files.find((f) => f.path.replace(/^\/+/, '') === 'package.json');
      const deps = (() => { try { const p = JSON.parse(pkg.content); return { ...p.dependencies, ...p.devDependencies }; } catch { return {}; } })();
      framework = deps.next ? 'next' : deps.nuxt ? 'nuxt' : deps.astro ? 'astro'
        : deps['@sveltejs/kit'] ? 'sveltekit' : deps.svelte ? 'svelte' : deps.vue ? 'vue'
        : deps.gatsby ? 'gatsby' : (deps.vite || deps.react) ? 'vite' : 'vite';
    }
    try {
      await fetch(`${req.protocol}://${req.get('host')}/api/github/inject-workflow`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: req.headers.authorization },
        body: JSON.stringify({ owner, repo: repoName, type: deployType, framework, isStatic: framework === 'static', branch: defaultBranch }),
      });
    } catch (e) { log.warn('[GitHub] push-project workflow inject failed', { error: e.message }); }

    // Link the repo to a site/function record for deploy-from-github matching.
    const gitUrl = `https://github.com/${owner}/${repoName}`;
    if (deployType === 'pages') {
      await db.query(
        `INSERT INTO user_sites (user_id, name, slug, git_url, branch, source, status)
         VALUES ($1,$2,$3,$4,$5,'github','building')
         ON CONFLICT (user_id, slug) DO UPDATE SET git_url=$4, branch=$5, updated_at=NOW()`,
        [userId, project.name, repoName, gitUrl, defaultBranch]
      ).catch(() => {});
    }

    log.info('[GitHub] push-project success', { userId, repo: `${owner}/${repoName}`, files: files.length, deployType });
    res.json({ success: true, repo_url: gitUrl, repo: `${owner}/${repoName}`, files_pushed: Math.min(files.length, 300), deploy_type: deployType });
  } catch (e) {
    log.error('[GitHub] push-project failed', { error: e.message });
    sendError(res, e, 'githubIntegrationRoutes');
  }
});

// Default output dir per framework (used when the caller doesn't specify one).
const FRAMEWORK_OUTPUT = {
  next: '.next', nextjs: '.next', nuxt: '.output/public', astro: 'dist',
  vite: 'dist', react: 'dist', vue: 'dist', svelte: 'build', sveltekit: 'build',
  solid: 'dist', gatsby: 'public', angular: 'dist', remix: 'build', static: '.',
};
const FRAMEWORK_BUILD = {
  next: 'npm run build && npx next export || true', nextjs: 'npm run build && npx next export || true',
};

/**
 * Generate the GHA workflow YAML for GenofX deploys.
 * framework-aware: static sites upload as-is (no npm/build); build frameworks
 * run install+build then upload the framework's output dir.
 */
function generateWorkflowYaml({ type, framework, buildCommand, outputDir, branch, isStatic }) {
  if (type === 'function') {
    return `name: Deploy to GenofX Functions
on:
  push:
    branches: [${branch}]

jobs:
  deploy:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4

      - uses: actions/setup-node@v4
        with:
          node-version: '20'
          cache: 'npm'

      - run: npm ci

      - name: Deploy to GenofX
        env:
          GENOFX_DEPLOY_TOKEN: \${{ secrets.GENOFX_DEPLOY_TOKEN }}
        run: |
          zip -r deploy.zip . -x "node_modules/*" ".git/*"
          curl -X POST https://api.genofx.com/api/functions/deploy-from-github \\
            -H "Authorization: Bearer \$GENOFX_DEPLOY_TOKEN" \\
            -F "code=@deploy.zip" \\
            -F "repo=\${{ github.repository }}"
`;
  }

  // ── Pages type — branch on static vs build framework ──────────────────────
  const fw = (framework || '').toLowerCase();
  const staticSite = isStatic || fw === 'static' || fw === '' || fw === 'html';

  if (staticSite) {
    // No build step: zip the repo (or a configured subdir) and upload as-is.
    const dir = outputDir && outputDir !== '.' ? outputDir : '.';
    return `name: Deploy to GenofX Pages (static)
on:
  push:
    branches: [${branch}]

jobs:
  deploy:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4

      - name: Deploy static site to GenofX Pages
        env:
          GENOFX_DEPLOY_TOKEN: \${{ secrets.GENOFX_DEPLOY_TOKEN }}
        run: |
          cd ${dir}
          zip -r \${{ runner.temp }}/deploy.zip . -x ".git/*" "node_modules/*"
          curl -X POST https://api.genofx.com/api/pages/deploy-from-github \\
            -H "Authorization: Bearer \$GENOFX_DEPLOY_TOKEN" \\
            -F "archive=@\${{ runner.temp }}/deploy.zip" \\
            -F "repo=\${{ github.repository }}"
`;
  }

  // Build framework: install → build → upload the framework's output dir.
  const build = buildCommand || FRAMEWORK_BUILD[fw] || 'npm run build';
  const dir = outputDir || FRAMEWORK_OUTPUT[fw] || 'dist';
  return `name: Deploy to GenofX Pages (${fw || 'build'})
on:
  push:
    branches: [${branch}]

jobs:
  deploy:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4

      - uses: actions/setup-node@v4
        with:
          node-version: '20'
          cache: 'npm'

      - name: Install
        run: npm ci || npm install

      - name: Build
        run: ${build}

      - name: Deploy to GenofX Pages
        env:
          GENOFX_DEPLOY_TOKEN: \${{ secrets.GENOFX_DEPLOY_TOKEN }}
        run: |
          cd ${dir}
          zip -r \${{ runner.temp }}/deploy.zip .
          curl -X POST https://api.genofx.com/api/pages/deploy-from-github \\
            -H "Authorization: Bearer \$GENOFX_DEPLOY_TOKEN" \\
            -F "archive=@\${{ runner.temp }}/deploy.zip" \\
            -F "repo=\${{ github.repository }}"
`;
}

/**
 * Set a repository secret using GitHub's encrypted secrets API
 */
async function setRepoSecret(accessToken, owner, repo, secretName, secretValue) {
  // Get the repo's public key for secret encryption
  const keyRes = await fetch(`https://api.github.com/repos/${owner}/${repo}/actions/secrets/public-key`, {
    headers: { Authorization: `Bearer ${accessToken}`, 'User-Agent': 'GenofX' },
  });
  if (!keyRes.ok) throw new Error('Failed to get repo public key');

  const { key, key_id } = await keyRes.json();

  // Encrypt the secret using libsodium (tweetnacl compatible)
  const sodium = require('tweetnacl');
  const { encode: encodeBase64 } = require('tweetnacl-util');

  const keyBytes = Buffer.from(key, 'base64');
  const messageBytes = Buffer.from(secretValue);
  const encrypted = sodium.box.seal(messageBytes, keyBytes);
  const encryptedBase64 = encodeBase64(encrypted);

  // Set the secret
  const setRes = await fetch(`https://api.github.com/repos/${owner}/${repo}/actions/secrets/${secretName}`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${accessToken}`, 'User-Agent': 'GenofX', 'Content-Type': 'application/json' },
    body: JSON.stringify({ encrypted_value: encryptedBase64, key_id }),
  });

  if (!setRes.ok) {
    const err = await setRes.text();
    throw new Error(`Failed to set secret: ${err}`);
  }
}

module.exports = router;
