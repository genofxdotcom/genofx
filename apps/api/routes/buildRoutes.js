const { sendError } = require('../utils/sendError');
/**
 * GenofX Build — Build & compilation compute
 * 
 * POST   /api/build/projects         — Create a build project
 * GET    /api/build/projects         — List projects
 * GET    /api/build/projects/:id     — Get project detail
 * PATCH  /api/build/projects/:id     — Update project config
 * DELETE /api/build/projects/:id     — Delete project
 * POST   /api/build/projects/:id/trigger — Trigger a build
 * GET    /api/build/projects/:id/builds  — List builds for project
 * GET    /api/build/builds/:id       — Get build detail + logs
 */

const express = require('express');
const router = express.Router();
const { requireAuth } = require('../middleware/auth');
const db = require('../config/db');
require('../services/deployInfo').ensure();
const meter = require('../services/meterService');
const { log } = require('../utils/logger');

// List projects
router.get('/projects', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  try {
    const r = await db.query(
      `SELECT id, name, git_url, branch, build_command, status, last_build_id, created_at, updated_at
       FROM build_projects WHERE user_id=$1 ORDER BY updated_at DESC`,
      [userId]
    );
    res.json({ projects: r.rows });
  } catch (e) {
    sendError(res, e, 'buildRoutes');
  }
});

// Create project
router.post('/projects', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  const { name, gitUrl, branch, buildCommand, installCommand, outputDir, nodeVersion, envVars } = req.body;
  if (!name) return res.status(400).json({ error: 'name is required' });

  try {
    const r = await db.query(
      `INSERT INTO build_projects (user_id, name, git_url, branch, build_command, install_command, output_dir, node_version, env_vars)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
      [userId, name, gitUrl || null, branch || 'main', buildCommand || 'npm run build',
       installCommand || 'npm ci', outputDir || 'dist', nodeVersion || '20', JSON.stringify(envVars || {})]
    );
    res.status(201).json({ project: r.rows[0] });
  } catch (e) {
    sendError(res, e, 'buildRoutes');
  }
});

// Get project detail
router.get('/projects/:id', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  try {
    const r = await db.query(`SELECT * FROM build_projects WHERE id=$1 AND user_id=$2`, [req.params.id, userId]);
    if (!r.rows[0]) return res.status(404).json({ error: 'Project not found' });
    res.json({ project: r.rows[0] });
  } catch (e) {
    sendError(res, e, 'buildRoutes');
  }
});

// Update project
router.patch('/projects/:id', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  const { name, gitUrl, branch, buildCommand, installCommand, outputDir, nodeVersion, envVars } = req.body;
  try {
    const r = await db.query(
      `UPDATE build_projects SET
        name=COALESCE($3,name), git_url=COALESCE($4,git_url), branch=COALESCE($5,branch),
        build_command=COALESCE($6,build_command), install_command=COALESCE($7,install_command),
        output_dir=COALESCE($8,output_dir), node_version=COALESCE($9,node_version),
        env_vars=COALESCE($10,env_vars), updated_at=NOW()
       WHERE id=$1 AND user_id=$2 RETURNING *`,
      [req.params.id, userId, name, gitUrl, branch, buildCommand, installCommand, outputDir, nodeVersion, envVars ? JSON.stringify(envVars) : null]
    );
    if (!r.rows[0]) return res.status(404).json({ error: 'Project not found' });
    res.json({ project: r.rows[0] });
  } catch (e) {
    sendError(res, e, 'buildRoutes');
  }
});

// Delete project
router.delete('/projects/:id', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  try {
    const r = await db.query(`DELETE FROM build_projects WHERE id=$1 AND user_id=$2 RETURNING id`, [req.params.id, userId]);
    if (!r.rows[0]) return res.status(404).json({ error: 'Project not found' });
    res.json({ deleted: true });
  } catch (e) {
    sendError(res, e, 'buildRoutes');
  }
});

// Trigger build
router.post('/projects/:id/trigger', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  try {
    const check = await meter.checkLimit(userId, 'build_minutes', 1);
    if (!check.allowed) return res.status(402).json({ error: 'You have used the free build minutes and have no credits. Add credits to keep building.', code: 'free_limit_no_credits', usage: check });

    const project = await db.query(`SELECT * FROM build_projects WHERE id=$1 AND user_id=$2`, [req.params.id, userId]);
    if (!project.rows[0]) return res.status(404).json({ error: 'Project not found' });
    const p = project.rows[0];

    // Resolve the right provider token for private clones (GitHub or GitLab).
    const isGitlab = /gitlab\.com/i.test(p.git_url || '');
    let token = null;
    try {
      const tbl = isGitlab ? 'gitlab_connections' : 'github_connections';
      const conn = await db.query(`SELECT access_token FROM ${tbl} WHERE user_id=$1 AND is_active=true ORDER BY is_default DESC, connected_at DESC LIMIT 1`, [userId]);
      token = conn.rows[0]?.access_token || null;
    } catch {}

    // Launch on Fargate Spot (on-demand fallback inside the service).
    const fargate = require('../services/fargateBuildService');
    const result = await fargate.startBuild({
      userId, projectId: req.params.id,
      gitUrl: p.git_url, branch: p.branch,
      installCommand: p.install_command, buildCommand: p.build_command,
      outputDir: p.output_dir, nodeVersion: p.node_version,
      token, provider: isGitlab ? 'gitlab' : 'github',
    });
    await db.query(`UPDATE build_projects SET status='building', last_build_id=$2, updated_at=NOW() WHERE id=$1`, [req.params.id, result.buildId]).catch(() => {});

    log.info('[Build] Fargate build started', { buildId: result.buildId, projectId: req.params.id, userId, capacity: result.capacity });
    res.json({ build: { id: result.buildId, status: result.status, capacity: result.capacity } });
  } catch (e) {
    log.error('[Build] Trigger error', { error: e.message });
    sendError(res, e, 'buildRoutes');
  }
});

/**
 * POST /api/build/callback — Receive status updates from EC2 Spot workers
 * Protected by shared secret (worker knows this secret)
 */
router.post('/callback', async (req, res) => {
  // Per-build token (HMAC of the buildId) - see fargateBuildService. A leaked token can only report on ITS build.
  const secret = req.headers['x-build-secret'] || req.body.secret;
  let ok = false;
  try { ok = require('../services/fargateBuildService').verifyCallback(req.body.buildId, secret); } catch { ok = false; }
  if (!ok) return res.status(403).json({ error: 'Forbidden' });

  try {
    // Spot interruption: the task got the 2-min reclaim warning and posted 'interrupted'.
    // Re-queue once on on-demand Fargate so the build still completes.
    if (req.body.status === 'interrupted' && req.body.buildId) {
      const fargate = require('../services/fargateBuildService');
      try {
        const r = await fargate.requeueInterrupted(req.body.buildId);
        log.warn('[Build] spot interrupted, re-queued on-demand', { buildId: req.body.buildId, taskArn: r.taskArn });
        return res.json({ ok: true, requeued: true, capacity: r.capacity });
      } catch (e) {
        log.error('[Build] requeue failed', { buildId: req.body.buildId, error: e.message });
      }
    }
    const buildService = require('../services/buildService');
    await buildService.handleBuildCallback(req.body);
    res.json({ ok: true });
  } catch (e) {
    sendError(res, e, 'buildRoutes');
  }
});

/**
 * GET /api/build/queue — Get build queue depth (admin/dashboard)
 */
router.get('/queue', requireAuth, async (req, res) => {
  try {
    const buildService = require('../services/buildService');
    const depth = await buildService.getQueueDepth();
    res.json(depth);
  } catch (e) {
    res.json({ pending: 0, inFlight: 0, total: 0 });
  }
});

// List builds for project
router.get('/projects/:id/builds', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  try {
    const r = await db.query(
      `SELECT id, status, trigger_type, duration_seconds, artifact_size_bytes, error, created_at, completed_at
       FROM builds WHERE project_id=$1 AND user_id=$2 ORDER BY created_at DESC LIMIT 20`,
      [req.params.id, userId]
    );
    res.json({ builds: r.rows });
  } catch (e) {
    sendError(res, e, 'buildRoutes');
  }
});

// Builds of one Pages site / Function (newest first): status, live phase, commit, duration, error.
router.get('/targets/:type/:id', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  if (!['site', 'function'].includes(req.params.type)) return res.status(400).json({ error: 'type must be site or function' });
  try {
    const r = await db.query(
      `SELECT id, status, phase, capacity, commit_sha, commit_message, commit_author, deployed_by, trigger_type, branch, duration_seconds, error, created_at, completed_at
         FROM builds WHERE target_type=$1 AND target_id=$2 AND user_id=$3 ORDER BY created_at DESC LIMIT 20`,
      [req.params.type, req.params.id, userId]);
    res.json({ builds: r.rows });
  } catch (e) { sendError(res, e, 'buildRoutes'); }
});

// Get build detail
router.get('/builds/:id', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  try {
    const r = await db.query(`SELECT * FROM builds WHERE id=$1 AND user_id=$2`, [req.params.id, userId]);
    if (!r.rows[0]) return res.status(404).json({ error: 'Build not found' });
    res.json({ build: r.rows[0] });
  } catch (e) {
    sendError(res, e, 'buildRoutes');
  }
});

module.exports = router;

/**
 * GET /api/build/usage — Get user's build usage + meter status
 */
router.get('/usage', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  try {
    const meterService = require('../services/meterService');
    const usage = await meterService.getMonthlyUsage(userId);
    const breakdown = await meterService.getUsageBreakdown(userId);
    const { PLAN_LIMITS } = require('../config/plans');
    let plan = 'free';
    try { const r = await db.query(`SELECT plan FROM users WHERE id::text=$1 OR cognito_username=$1`, [userId]); plan = r.rows[0]?.plan || 'free'; } catch {}
    const limits = PLAN_LIMITS[plan];
    res.json({
      meters: {
        compute: { used: usage.compute || 0, limit: limits.compute_monthly, unit: 'requests' },
        build_minutes: { used: usage.build_minutes || 0, limit: limits.build_minutes_monthly, unit: 'minutes' },
        storage: { used: usage.storage || 0, limit: limits.storage_gb, unit: 'GB' },
      },
      breakdown,
      plan,
    });
  } catch (e) {
    sendError(res, e, 'buildRoutes');
  }
});
