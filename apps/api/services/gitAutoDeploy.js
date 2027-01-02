/**
 * gitAutoDeploy — deploy on push, for Pages, Functions and Hosting.
 *
 * enable():  stores a per-target hook (secret + id) and registers a `push` webhook on the repository, with the
 *            user's connected GitHub token (the repo scope covers hooks and commit statuses).
 * receive(): the webhook. Verifies the GitHub signature (HMAC SHA-256 of the raw body with the hook's secret),
 *            checks the branch, and starts the SAME build or deploy a manual "Deploy" starts.
 * status:    the commit carries a GitHub status with context "genofx/<service>": pending when the build starts,
 *            then success or failure when it ends. The status links to the build page on GenofX.
 *
 * GitLab repositories: deploys on push need the GitLab webhook API; this release reports that clearly and does
 * not register anything for GitLab yet.
 */
const crypto = require('crypto');
const db = require('../config/db');
const { log } = require('../utils/logger');

const PUBLIC_API = process.env.PUBLIC_API_URL || 'https://api.genofx.com';
const DASH = process.env.DASHBOARD_URL || 'https://dash.genofx.com';
const SERVICES = { pages: 'pages', functions: 'functions', hosting: 'hosting' };
const PAGE_PATH = { pages: 'pages', functions: 'functions', hosting: 'hosting' };

let tableReady = null;
const ensureTable = () => (tableReady ||= db.query(`
  CREATE TABLE IF NOT EXISTS git_auto_deploy (
    id UUID PRIMARY KEY,
    user_id TEXT NOT NULL,
    service TEXT NOT NULL,
    target_id TEXT NOT NULL,
    provider TEXT NOT NULL DEFAULT 'github',
    repo_full TEXT NOT NULL,
    branch TEXT NOT NULL,
    secret TEXT NOT NULL,
    github_hook_id TEXT,
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    last_sha TEXT,
    last_status TEXT,
    last_message TEXT,
    last_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (service, target_id)
  )`));

/** owner/repo of a GitHub URL (or null for anything else) */
const repoOf = (url) => {
  const m = /github\.com[/:]([^/]+)\/([^/]+?)(?:\.git)?\/?$/i.exec(String(url || ''));
  return m ? `${m[1]}/${m[2]}` : null;
};

/** The owned target row for a service, with its git url and branch. */
async function targetOf(userId, service, targetId) {
  if (service === 'pages') {
    const r = await db.query(`SELECT id, git_url AS url, branch FROM user_sites WHERE id=$1 AND user_id=$2`, [targetId, userId]);
    return r.rows[0] || null;
  }
  if (service === 'functions') {
    const r = await db.query(`SELECT id, git_url AS url, branch FROM user_functions WHERE id=$1 AND user_id=$2`, [targetId, userId]);
    return r.rows[0] || null;
  }
  if (service === 'hosting') {
    const r = await db.query(`SELECT id, git_repo AS url, git_branch AS branch, source_type FROM hosting_apps WHERE id=$1 AND user_id=$2`, [targetId, userId]);
    return r.rows[0] || null;
  }
  throw Object.assign(new Error(`unknown service: ${service}`), { status: 400 });
}

async function githubToken(userId) {
  const r = await db.query(`SELECT access_token FROM github_connections WHERE user_id=$1 AND is_active=true ORDER BY is_default DESC, connected_at DESC LIMIT 1`, [userId]);
  return r.rows[0]?.access_token || null;
}

// GitLab: the project is addressed by its URL-encoded path (the API accepts it in place of the numeric id).
const GL_STATE = { pending: 'pending', success: 'success', failure: 'failed', error: 'failed' };
function glPathOf(url) { return require('./frameworkDetect').gitlabPathOf(url); }
async function gitlabToken(userId) {
  return require('./unifiedBuild').tokenFor(userId, 'gitlab').catch(() => '');
}
async function gl(method, path, token, body) {
  const res = await fetch(`https://gitlab.com/api/v4${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'User-Agent': 'genofx' },
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null; try { data = await res.json(); } catch {}
  return { ok: res.ok, status: res.status, data };
}

async function gh(method, path, token, body) {
  const res = await fetch(`https://api.github.com${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'genofx' },
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null; try { data = await res.json(); } catch {}
  return { ok: res.ok, status: res.status, data };
}

/** Turn on deploy-on-push for one target. Registers the webhook on the repository. */
async function enable(userId, service, targetId) {
  await ensureTable();
  const t = await targetOf(userId, service, targetId);
  if (!t) throw Object.assign(new Error('Not found'), { status: 404 });
  if (!t.url) throw Object.assign(new Error('Connect a git repository first. Deploy on push needs a repository.'), { status: 400 });
  const branch = t.branch || 'main';
  if (glPathOf(t.url)) return enableGitlab(userId, service, targetId, t, branch);
  const repo = repoOf(t.url);
  if (!repo) throw Object.assign(new Error('Deploy on push supports GitHub and GitLab repositories.'), { status: 422 });
  const token = await githubToken(userId);
  if (!token) throw Object.assign(new Error('Connect your GitHub account first (Settings → Connections).'), { status: 409 });

  const existing = await db.query(`SELECT * FROM git_auto_deploy WHERE service=$1 AND target_id=$2`, [service, String(targetId)]);
  const hookId = existing.rows[0]?.id || crypto.randomUUID();
  const secret = existing.rows[0]?.secret || crypto.randomBytes(32).toString('hex');
  let ghHookId = existing.rows[0]?.github_hook_id || null;

  // Always register the repository's own push webhook with the user's token. (Earlier versions skipped this when a
  // GitHub App secret was set and relied on the App, which was never installed, so no push ever arrived.)
  if (ghHookId === 'app') ghHookId = null;
  if (!ghHookId) {
    const created = await gh('POST', `/repos/${repo}/hooks`, token, {
      name: 'web', active: true, events: ['push'],
      config: { url: `${PUBLIC_API}/api/git-deploy/hooks/${hookId}`, content_type: 'json', secret, insecure_ssl: '0' },
    });
    if (created.ok) {
      ghHookId = String(created.data.id);
    } else if (process.env.GITHUB_APP_WEBHOOK_SECRET && (created.status === 403 || created.status === 404 || created.status === 422)) {
      // The GitHub App connection cannot create repository hooks (its permissions do not include webhooks). The App's
      // own webhook (configured on the App, one URL for every installed repository) delivers the pushes instead.
      ghHookId = 'app';
    } else {
      const msg = created.data?.message || `GitHub answered ${created.status}`;
      throw Object.assign(new Error(`Could not register the webhook on ${repo}: ${msg}. Deploy on push needs a GitHub App with the Webhooks permission and the push event, or admin access to the repository.`), { status: 422 });
    }
  }
  await db.query(
    `INSERT INTO git_auto_deploy (id, user_id, service, target_id, provider, repo_full, branch, secret, github_hook_id, enabled)
     VALUES ($1,$2,$3,$4,'github',$5,$6,$7,$8,TRUE)
     ON CONFLICT (service, target_id) DO UPDATE SET repo_full=EXCLUDED.repo_full, branch=EXCLUDED.branch, github_hook_id=EXCLUDED.github_hook_id, enabled=TRUE`,
    [hookId, String(userId), service, String(targetId), repo, branch, secret, ghHookId]);
  return status(userId, service, targetId);
}

/** GitLab: a project push hook with the secret as its token; the hook id is stored in github_hook_id (the column of hook ids). */
async function enableGitlab(userId, service, targetId, t, branch) {
  const path = glPathOf(t.url);
  const token = await gitlabToken(userId);
  if (!token) throw Object.assign(new Error('Connect your GitLab account first (Settings → Connections).'), { status: 409 });
  const existing = await db.query(`SELECT * FROM git_auto_deploy WHERE service=$1 AND target_id=$2`, [service, String(targetId)]);
  const hookId = existing.rows[0]?.id || crypto.randomUUID();
  const secret = existing.rows[0]?.secret || crypto.randomBytes(32).toString('hex');
  let glHookId = existing.rows[0]?.github_hook_id || null;
  if (!glHookId) {
    const created = await gl('POST', `/projects/${encodeURIComponent(path)}/hooks`, token, {
      url: `${PUBLIC_API}/api/git-deploy/hooks/${hookId}`, token: secret, push_events: true,
      push_events_branch_filter: branch, enable_ssl_verification: true,
    });
    if (!created.ok) {
      const msg = created.data?.message || created.data?.error || `GitLab answered ${created.status}`;
      throw Object.assign(new Error(`Could not register the push hook on ${path}: ${typeof msg === 'string' ? msg : JSON.stringify(msg)}. You need Maintainer access to the project.`), { status: 422 });
    }
    glHookId = String(created.data.id);
  }
  await db.query(
    `INSERT INTO git_auto_deploy (id, user_id, service, target_id, provider, repo_full, branch, secret, github_hook_id, enabled)
     VALUES ($1,$2,$3,$4,'gitlab',$5,$6,$7,$8,TRUE)
     ON CONFLICT (service, target_id) DO UPDATE SET provider='gitlab', repo_full=EXCLUDED.repo_full, branch=EXCLUDED.branch, github_hook_id=EXCLUDED.github_hook_id, secret=EXCLUDED.secret, enabled=TRUE`,
    [hookId, String(userId), service, String(targetId), path, branch, secret, glHookId]);
  return status(userId, service, targetId);
}

async function disable(userId, service, targetId) {
  await ensureTable();
  const r = await db.query(`SELECT * FROM git_auto_deploy WHERE service=$1 AND target_id=$2 AND user_id=$3`, [service, String(targetId), String(userId)]);
  const row = r.rows[0];
  if (!row) return { enabled: false };
  if (row.provider === 'gitlab') {
    const tok = await gitlabToken(userId);
    if (tok && row.github_hook_id) await gl('DELETE', `/projects/${encodeURIComponent(row.repo_full)}/hooks/${row.github_hook_id}`, tok).catch(() => {});
  } else {
    const token = await githubToken(userId);
    if (token && row.github_hook_id) await gh('DELETE', `/repos/${row.repo_full}/hooks/${row.github_hook_id}`, token).catch(() => {});
  }
  await db.query(`DELETE FROM git_auto_deploy WHERE id=$1`, [row.id]);
  return { enabled: false };
}

async function status(userId, service, targetId) {
  await ensureTable();
  const r = await db.query(`SELECT repo_full, branch, enabled, last_sha, last_status, last_message, last_at FROM git_auto_deploy WHERE service=$1 AND target_id=$2 AND user_id=$3`, [service, String(targetId), String(userId)]);
  const row = r.rows[0];
  if (!row) return { enabled: false };
  return { enabled: row.enabled, repo: row.repo_full, branch: row.branch, last: row.last_sha ? { sha: row.last_sha, status: row.last_status, message: row.last_message, at: row.last_at } : null };
}

async function isGitlabHook(userId, service, repo) {
  const r = await db.query(`SELECT 1 FROM git_auto_deploy WHERE user_id=$1 AND repo_full=$2 AND provider='gitlab' LIMIT 1`, [String(userId), String(repo || '')]).catch(() => ({ rows: [] }));
  return !!r.rows[0];
}

/** Post the commit status on GitHub (context genofx/<service>). Never throws: a status must not break a deploy. */
async function setCommitStatus({ userId, repo, sha, state, description, targetUrl, service }) {
  try {
    const isGl = await isGitlabHook(userId, service, repo);
    if (isGl) {
      const tok = await gitlabToken(userId);
      if (!tok || !repo || !sha) return false;
      const r = await gl('POST', `/projects/${encodeURIComponent(repo)}/statuses/${sha}`, tok, {
        state: GL_STATE[state] || 'failed', name: `genofx/${service}`, description: String(description).slice(0, 140), target_url: targetUrl,
      });
      if (!r.ok) log.warn('[gitAutoDeploy] gitlab commit status refused', { repo, sha, status: r.status });
      return r.ok;
    }
    const token = await githubToken(userId);
    if (!token || !repo || !sha) return false;
    // the builds table can hold a short sha (the runner's); GitHub's status API needs the full one
    let fullSha = sha;
    if (sha.length < 40) {
      const c = await gh('GET', `/repos/${repo}/commits/${sha}`, token);
      if (c.ok && c.data?.sha) fullSha = c.data.sha;
    }
    const r = await gh('POST', `/repos/${repo}/statuses/${fullSha}`, token, {
      state, description: String(description).slice(0, 140), target_url: targetUrl, context: `genofx/${service}`,
    });
    if (!r.ok) log.warn('[gitAutoDeploy] commit status refused', { repo, sha, status: r.status, msg: r.data?.message });
    return r.ok;
  } catch (e) {
    log.warn('[gitAutoDeploy] commit status failed', { error: e.message });
    return false;
  }
}

const buildUrl = (service, id) => `${DASH}/${PAGE_PATH[service]}/${id}`;

async function recordLast(service, targetId, sha, status, message) {
  await db.query(`UPDATE git_auto_deploy SET last_sha=$3, last_status=$4, last_message=$5, last_at=NOW() WHERE service=$1 AND target_id=$2`,
    [service, String(targetId), sha, status, String(message || '').slice(0, 300)]).catch(() => {});
}

/** Start the deploy for one target. Returns the id of the build (or null for hosting, which deploys in-process). */
async function trigger(hook, sha, message, author) {
  const { user_id: userId, service, target_id: targetId, repo_full: repo } = hook;
  const target = buildUrl(service, targetId);
  await recordLast(service, targetId, sha, 'pending', message);
  const info = { sha, message, author, trigger: 'git-push' };
  await setCommitStatus({ userId, repo, sha, state: 'pending', description: 'Deploying on GenofX…', targetUrl: target, service });

  if (service === 'pages' || service === 'functions') {
    const unified = require('./unifiedBuild');
    const row = service === 'pages'
      ? (await db.query(`SELECT * FROM user_sites WHERE id=$1 AND user_id=$2`, [targetId, userId])).rows[0]
      : (await db.query(`SELECT * FROM user_functions WHERE id=$1 AND user_id=$2`, [targetId, userId])).rows[0];
    if (!row) throw new Error('target no longer exists');
    const out = service === 'pages' ? await unified.startSiteBuild(userId, row) : await unified.startFunctionBuild(userId, row);
    const buildId = out?.build?.buildId;
    if (buildId) {
      // the build finishes through unifiedBuild.finalize, which reports the commit status from these fields
      await db.query(`UPDATE builds SET commit_sha=$2, trigger_type='git-push' WHERE id=$1`, [buildId, sha]);
      await require('./deployInfo').record('builds', buildId, info);
    }
    if (service === 'pages' && out?.deployment?.id) await require('./deployInfo').record('site_deployments', out.deployment.id, info);
    return buildId || null;
  }

  if (service === 'hosting') {
    const hosting = require('./hostingService');
    const r = await db.query(`SELECT a.*, n.id AS nid FROM hosting_apps a LEFT JOIN hosting_nodes n ON n.id=a.node_id WHERE a.id=$1 AND a.user_id=$2`, [targetId, userId]);
    const app = r.rows[0];
    if (!app) throw new Error('target no longer exists');
    const node = (await db.query(`SELECT * FROM hosting_nodes WHERE id=$1`, [app.node_id])).rows[0];
    if (!node) throw new Error('this app has no hosting node yet');
    const commit = { sha, message: require('./deployInfo').clip(message, 200), author: author || null, by: author ? `Push by ${author}` : 'Push by GitHub' };
    hosting.deployApp(node, app.coolify_app_uuid || `gx-${app.slug}`, { trigger: 'git-push', commit, rebuild: true })
      .then(async () => {
        await recordLast(service, targetId, sha, 'success', message);
        await setCommitStatus({ userId, repo, sha, state: 'success', description: 'Deployed on GenofX', targetUrl: target, service });
      })
      .catch(async (e) => {
        await recordLast(service, targetId, sha, 'failure', e.message);
        await setCommitStatus({ userId, repo, sha, state: 'failure', description: `Deploy failed: ${e.message}`.slice(0, 140), targetUrl: target, service });
      });
    return null;
  }
  throw new Error(`unknown service: ${service}`);
}

/** Called by unifiedBuild.finalize for every finished build: reports the commit status of a push-triggered build. */
async function reportBuild(buildId, buildStatus, error) {
  const r = await db.query(`SELECT b.commit_sha, b.trigger_type, b.git_url, b.user_id, b.target_type, b.target_id FROM builds b WHERE b.id=$1`, [buildId]);
  const b = r.rows[0];
  if (!b || b.trigger_type !== 'git-push' || !b.commit_sha || !b.target_type) return;
  const state = buildStatus === 'success' ? 'success' : buildStatus === 'cancelled' ? 'error' : 'failure';
  const description = state === 'success' ? 'Deployed on GenofX' : state === 'error' ? 'Build cancelled' : `Build failed: ${String(error || 'see the build log').slice(0, 100)}`;
  // GitHub repositories are owner/name; GitLab projects are their full path (group/project)
  const repo = repoOf(b.git_url) || require('./frameworkDetect').gitlabPathOf(b.git_url);
  // the builds table says 'site' and 'function'; the public service names are pages and functions
  const svc = b.target_type === 'site' ? 'pages' : b.target_type === 'function' ? 'functions' : b.target_type;
  await recordLast(svc, b.target_id, b.commit_sha, state === 'success' ? 'success' : state === 'error' ? 'cancelled' : 'failure', description);
  await setCommitStatus({ userId: b.user_id, repo, sha: b.commit_sha, state, description, targetUrl: buildUrl(svc, b.target_id), service: svc });
}

/** Receive a webhook for one hook id. `raw` is the exact request body (the signature covers it). */
async function receive(hookId, raw, headers) {
  // hook ids are UUIDs; anything else is not a hook (and would otherwise fail the UUID cast in the query)
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(hookId || ''))) return { code: 404, body: { error: 'unknown hook' } };
  await ensureTable();
  const r = await db.query(`SELECT * FROM git_auto_deploy WHERE id=$1`, [hookId]);
  const hook = r.rows[0];
  if (!hook) return { code: 404, body: { error: 'unknown hook' } };
  if (hook.provider === 'gitlab') {
    // GitLab sends the token we set as a plain header; compare it in constant time
    const got = String(headers['x-gitlab-token'] || '');
    const okT = got.length === hook.secret.length && crypto.timingSafeEqual(Buffer.from(got), Buffer.from(hook.secret));
    if (!okT) return { code: 401, body: { error: 'bad token' } };
    if (headers['x-gitlab-event'] !== 'Push Hook') return { code: 202, body: { ignored: headers['x-gitlab-event'] || 'no event' } };
  } else {
    const sig = String(headers['x-hub-signature-256'] || '');
    const expected = 'sha256=' + crypto.createHmac('sha256', hook.secret).update(raw).digest('hex');
    const ok = sig.length === expected.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
    if (!ok) return { code: 401, body: { error: 'bad signature' } };
    const event = headers['x-github-event'];
    if (event === 'ping') return { code: 200, body: { pong: true } };
    if (event !== 'push') return { code: 202, body: { ignored: event } };
  }
  let payload; try { payload = JSON.parse(raw.toString('utf8')); } catch { return { code: 400, body: { error: 'bad json' } }; }
  return handlePush(hook, payload);
}

/** A push to the target's branch: start the deploy (the same build a manual Deploy starts) and report the commit. */
async function handlePush(hook, payload) {
  if (payload.ref !== `refs/heads/${hook.branch}`) return { code: 202, body: { ignored: 'other branch', ref: payload.ref } };
  if (!hook.enabled) return { code: 202, body: { ignored: 'disabled' } };
  if (payload.deleted) return { code: 202, body: { ignored: 'branch deleted' } };
  const sha = payload.after;
  const message = payload.head_commit?.message || (Array.isArray(payload.commits) && payload.commits.length ? payload.commits[payload.commits.length - 1].message : '') || '';
  const author = payload.head_commit?.author?.username || payload.head_commit?.author?.name || payload.pusher?.name || '';
  // One push can arrive twice: once through the repository's own hook, once through the GitHub App webhook. Claim the
  // commit atomically; the second delivery finds it already claimed and does nothing.
  const claim = await db.query(`UPDATE git_auto_deploy SET last_sha=$2 WHERE id=$1 AND last_sha IS DISTINCT FROM $2 RETURNING id`, [hook.id, sha]);
  if (!claim.rows[0]) return { code: 202, body: { ignored: 'this commit is already being deployed', sha } };
  try {
    const buildId = await trigger(hook, sha, message, author);
    log.info('[gitAutoDeploy] push deploy started', { service: hook.service, target: hook.target_id, sha, buildId });
    return { code: 202, body: { deploying: true, service: hook.service, sha, buildId } };
  } catch (e) {
    await recordLast(hook.service, hook.target_id, sha, 'failure', e.message);
    await setCommitStatus({ userId: hook.user_id, repo: hook.repo_full, sha, state: 'failure', description: `Deploy not started: ${e.message}`.slice(0, 140), targetUrl: buildUrl(hook.service, hook.target_id), service: hook.service });
    return { code: 500, body: { error: e.message } };
  }
}

/**
 * The GitHub App's webhook: one for every repository the App is installed on. The App sends push events here, so no
 * per-repository hook is needed. Signed with GITHUB_APP_WEBHOOK_SECRET. Every enabled target on that repo and branch deploys.
 */
async function receiveApp(raw, headers) {
  await ensureTable();
  const secret = process.env.GITHUB_APP_WEBHOOK_SECRET || '';
  if (!secret) return { code: 503, body: { error: 'app webhook not configured' } };
  const sig = String(headers['x-hub-signature-256'] || '');
  const expected = 'sha256=' + crypto.createHmac('sha256', secret).update(raw).digest('hex');
  const ok = sig.length === expected.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
  if (!ok) return { code: 401, body: { error: 'bad signature' } };
  const event = headers['x-github-event'];
  if (event === 'ping') return { code: 200, body: { pong: true } };
  if (event !== 'push') return { code: 202, body: { ignored: event || 'no event' } };
  let payload; try { payload = JSON.parse(raw.toString('utf8')); } catch { return { code: 400, body: { error: 'bad json' } }; }
  const repo = String(payload.repository?.full_name || '');
  const branch = String(payload.ref || '').replace(/^refs\/heads\//, '');
  if (!repo || !branch) return { code: 202, body: { ignored: 'no repository or branch' } };
  const rows = (await db.query(
    `SELECT * FROM git_auto_deploy WHERE provider='github' AND lower(repo_full)=lower($1) AND branch=$2 AND enabled`, [repo, branch])).rows;
  if (!rows.length) return { code: 202, body: { ignored: 'no enabled target for this repository and branch' } };
  const results = [];
  for (const hook of rows) results.push({ service: hook.service, target: hook.target_id, ...(await handlePush(hook, payload)).body });
  return { code: 202, body: { repo, branch, results } };
}

module.exports = { enable, disable, status, receive, receiveApp, handlePush, reportBuild, repoOf, ensureTable, SERVICES };
