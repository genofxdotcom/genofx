// deployRuleService — CI/CD "build rules" for AI-builder deploy-mode projects.
//
// A rule links a git (provider, repo, branch) to a GenofX deploy target
// (hosting app / pages site / function). When a push webhook fires we find the matching
// active rule and trigger the correct redeploy. At link time we register a provider
// webhook (GitHub/GitLab) pointing at /api/ai/git-webhook.
//
// Prod has no auto-migrate, so ensureTable() lazily creates deploy_rules (mirrors
// scripts/migrate-deploy-rules.sql). All functions are defensive: a CI/CD rule must never
// break the primary deploy action.

const crypto = require('crypto');
const db = require('../config/db');
const { log } = require('../utils/logger');
const cicd = require('./cicdService');

let _tableReady = false;
async function ensureTable() {
  if (_tableReady) return;
  await db.query(`
    CREATE TABLE IF NOT EXISTS deploy_rules (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id VARCHAR(255) NOT NULL,
      project_id UUID,
      target_type VARCHAR(20) NOT NULL,
      target_id VARCHAR(255),
      app_slug VARCHAR(120),
      provider VARCHAR(20) NOT NULL,
      repo VARCHAR(255) NOT NULL,
      branch VARCHAR(255) NOT NULL DEFAULT 'main',
      auto_deploy BOOLEAN NOT NULL DEFAULT TRUE,
      webhook_id VARCHAR(255),
      webhook_secret TEXT,
      last_triggered_at TIMESTAMPTZ,
      last_status VARCHAR(20),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);
  await db.query(`CREATE INDEX IF NOT EXISTS idx_deploy_rules_repo ON deploy_rules (provider, lower(repo), branch) WHERE auto_deploy = TRUE`).catch(() => {});
  await db.query(`CREATE INDEX IF NOT EXISTS idx_deploy_rules_project ON deploy_rules (project_id)`).catch(() => {});
  _tableReady = true;
}

const WEBHOOK_URL = `${process.env.API_PUBLIC_URL || 'https://api.genofx.com'}/api/ai/git-webhook`;

// Normalize a repo identifier to 'owner/name' for github; passthrough for gitlab path/id.
function normRepo(repo) {
  if (!repo) return '';
  let r = String(repo).trim();
  r = r.replace(/^git@([^:]+):/, '');          // git@github.com:owner/name
  r = r.replace(/^https?:\/\/[^/]+\//, '');      // https://host/owner/name
  r = r.replace(/^(?:www\.)?(?:github|gitlab)\.com\//i, ''); // schemeless host/owner/name
  r = r.replace(/\.git$/, '').replace(/^\/+|\/+$/g, '');
  return r;
}

// ─── Create/replace a build rule for a project target, and register the webhook ──
// opts: { userId, projectId, targetType, targetId, appSlug, provider, repo, branch,
//         accessToken, gitlabProjectId }
async function upsertRule(opts) {
  await ensureTable();
  const repo = normRepo(opts.repo);
  const branch = opts.branch || 'main';
  const provider = opts.provider;

  // Register the provider webhook (best-effort; a rule is still useful without it for
  // in-workspace triggers / manual syncs). Reuse an existing hook if we already have one.
  let webhook = { webhook_id: null, webhook_secret: null };
  try {
    const existing = await db.query(
      `SELECT webhook_id, webhook_secret FROM deploy_rules
       WHERE user_id=$1 AND provider=$2 AND lower(repo)=lower($3) AND webhook_id IS NOT NULL LIMIT 1`,
      [opts.userId, provider, repo]
    );
    if (existing.rows[0]) {
      webhook = existing.rows[0];
    } else if (opts.accessToken) {
      if (provider === 'github') {
        const [owner, name] = repo.split('/');
        if (owner && name) webhook = await cicd.registerGitHubWebhook(owner, name, opts.accessToken, WEBHOOK_URL);
      } else if (provider === 'gitlab') {
        const pid = opts.gitlabProjectId || encodeURIComponent(repo);
        webhook = await cicd.registerGitLabWebhook(pid, opts.accessToken, WEBHOOK_URL);
      }
    }
  } catch (e) {
    log?.('[deployRule] webhook registration failed (non-fatal):', e.message);
  }

  const r = await db.query(
    `INSERT INTO deploy_rules (user_id, project_id, target_type, target_id, app_slug, provider, repo, branch, webhook_id, webhook_secret)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
     RETURNING *`,
    [opts.userId, opts.projectId || null, opts.targetType, opts.targetId || null, opts.appSlug || null,
     provider, repo, branch, webhook.webhook_id || null, webhook.webhook_secret || null]
  );
  return r.rows[0];
}

async function listRulesForProject(userId, projectId) {
  await ensureTable();
  const r = await db.query(
    `SELECT id, project_id, target_type, target_id, app_slug, provider, repo, branch, auto_deploy,
            last_triggered_at, last_status, created_at
     FROM deploy_rules WHERE user_id=$1 AND project_id=$2 ORDER BY created_at DESC`,
    [userId, projectId]
  ).catch(() => ({ rows: [] }));
  return r.rows;
}

// Find active rules matching an incoming push (provider + repo + branch).
async function findRulesForPush(provider, repo, branch) {
  await ensureTable();
  const r = await db.query(
    `SELECT * FROM deploy_rules
     WHERE provider=$1 AND lower(repo)=lower($2) AND branch=$3 AND auto_deploy=TRUE`,
    [provider, normRepo(repo), branch]
  ).catch(() => ({ rows: [] }));
  return r.rows;
}

async function markTriggered(ruleId, status) {
  await db.query(`UPDATE deploy_rules SET last_triggered_at=NOW(), last_status=$2, updated_at=NOW() WHERE id=$1`, [ruleId, status]).catch(() => {});
}

// ─── Trigger the correct redeploy for a matched rule ─────────────────────────
// Returns { success, service, detail }.
async function triggerDeploy(rule, { commitSha } = {}) {
  try {
    if (rule.target_type === 'hosting') {
      const hosting = require('./hostingService');
      const ar = await db.query(
        `SELECT a.*, n.coolify_url, n.coolify_token FROM hosting_apps a
         LEFT JOIN hosting_nodes n ON n.id=a.node_id WHERE a.id=$1`, [rule.target_id]
      );
      const app = ar.rows[0];
      if (!app || !app.coolify_app_uuid) throw new Error('Hosting app not found');
      await hosting.deployApp({ coolify_url: app.coolify_url, coolify_token: app.coolify_token }, app.coolify_app_uuid);
      await db.query(
        `INSERT INTO hosting_deployments (app_id, status, commit_sha, trigger, created_at)
         VALUES ($1,'building',$2,'push',NOW())`, [app.id, commitSha || null]
      ).catch(() => {});
      await db.query(`UPDATE hosting_apps SET status='building', last_deploy_at=NOW() WHERE id=$1`, [app.id]).catch(() => {});
      await markTriggered(rule.id, 'building');
      return { success: true, service: 'hosting', detail: app.slug };
    }

    if (rule.target_type === 'pages') {
      // Pages redeploy from git is handled by the user's injected GH Actions workflow;
      // here we just record intent + let the workflow's deploy-from-github callback update status.
      await markTriggered(rule.id, 'queued');
      return { success: true, service: 'pages', detail: 'workflow', note: 'Pages sync runs via the injected GitHub/GitLab workflow' };
    }

    if (rule.target_type === 'function') {
      await markTriggered(rule.id, 'queued');
      return { success: true, service: 'function', detail: 'workflow', note: 'Function sync runs via the injected deploy workflow' };
    }

    throw new Error(`Unknown target_type ${rule.target_type}`);
  } catch (e) {
    await markTriggered(rule.id, 'failed');
    log?.('[deployRule] triggerDeploy failed:', e.message);
    return { success: false, error: e.message };
  }
}

module.exports = { ensureTable, upsertRule, listRulesForProject, findRulesForPush, triggerDeploy, normRepo, markTriggered };
