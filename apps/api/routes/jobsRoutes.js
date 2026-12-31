const { sendError } = require('../utils/sendError');
/**
 * GenofX Jobs — Durable background compute
 * 
 * POST   /api/jobs           — Create a job
 * GET    /api/jobs           — List jobs
 * GET    /api/jobs/:id       — Get job detail
 * PATCH  /api/jobs/:id       — Update job
 * DELETE /api/jobs/:id       — Delete job
 * POST   /api/jobs/:id/run   — Manually trigger a job run
 * POST   /api/jobs/:id/pause — Pause/resume job
 * GET    /api/jobs/:id/runs  — Get run history
 */

const express = require('express');
const router = express.Router();
const { requireAuth } = require('../middleware/auth');
const db = require('../config/db');
const meter = require('../services/meterService');
const { log } = require('../utils/logger');

// List jobs
router.get('/', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  try {
    const r = await db.query(
      `SELECT id, name, description, status, current_step, total_runs, total_steps_executed, cron, next_run_at, last_run_at, created_at
       FROM user_jobs WHERE user_id=$1 ORDER BY created_at DESC`,
      [userId]
    );
    res.json({ jobs: r.rows });
  } catch (e) {
    sendError(res, e, 'jobsRoutes');
  }
});

// Create job
router.post('/', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  const { name, description, steps, cron, maxRetries } = req.body;
  if (!name || !steps || !Array.isArray(steps) || steps.length === 0) {
    return res.status(400).json({ error: 'name and steps (array) are required' });
  }

  try {
    let nextRunAt = null;
    if (cron) {
      try {
        const parser = require('cron-parser');
        nextRunAt = parser.parseExpression(cron, { tz: 'UTC' }).next().toISOString();
      } catch {}
    }

    const r = await db.query(
      `INSERT INTO user_jobs (user_id, name, description, steps, cron, max_retries, next_run_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [userId, name, description || null, JSON.stringify(steps), cron || null, maxRetries || 3, nextRunAt]
    );
    res.status(201).json({ job: r.rows[0] });
  } catch (e) {
    sendError(res, e, 'jobsRoutes');
  }
});

// Get job detail
router.get('/:id', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  try {
    const r = await db.query(`SELECT * FROM user_jobs WHERE id=$1 AND user_id=$2`, [req.params.id, userId]);
    if (!r.rows[0]) return res.status(404).json({ error: 'Job not found' });
    res.json({ job: r.rows[0] });
  } catch (e) {
    sendError(res, e, 'jobsRoutes');
  }
});

// Update job
router.patch('/:id', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  const { name, description, steps, cron, maxRetries } = req.body;
  try {
    const r = await db.query(
      `UPDATE user_jobs SET
        name=COALESCE($3,name), description=COALESCE($4,description),
        steps=COALESCE($5,steps), cron=COALESCE($6,cron),
        max_retries=COALESCE($7,max_retries), updated_at=NOW()
       WHERE id=$1 AND user_id=$2 RETURNING *`,
      [req.params.id, userId, name, description, steps ? JSON.stringify(steps) : null, cron, maxRetries]
    );
    if (!r.rows[0]) return res.status(404).json({ error: 'Job not found' });
    res.json({ job: r.rows[0] });
  } catch (e) {
    sendError(res, e, 'jobsRoutes');
  }
});

// Delete job
router.delete('/:id', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  try {
    const r = await db.query(`DELETE FROM user_jobs WHERE id=$1 AND user_id=$2 RETURNING id`, [req.params.id, userId]);
    if (!r.rows[0]) return res.status(404).json({ error: 'Job not found' });
    res.json({ deleted: true });
  } catch (e) {
    sendError(res, e, 'jobsRoutes');
  }
});

// Trigger job run
router.post('/:id/run', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  try {
    const check = await meter.checkLimit(userId, 'compute', 1);
    if (!check.allowed) return res.status(402).json({ error: 'You have used the free compute allowance and have no credits. Add credits to keep running jobs.', code: 'free_limit_no_credits', usage: check });

    const job = await db.query(`SELECT * FROM user_jobs WHERE id=$1 AND user_id=$2`, [req.params.id, userId]);
    if (!job.rows[0]) return res.status(404).json({ error: 'Job not found' });

    const runId = require('uuid').v4();
    await db.query(
      `INSERT INTO job_runs (id, job_id, user_id, status) VALUES ($1,$2,$3,'running')`,
      [runId, req.params.id, userId]
    );
    await db.query(`UPDATE user_jobs SET status='running', total_runs=total_runs+1, last_run_at=NOW() WHERE id=$1`, [req.params.id]);

    // Execute steps — supports function bindings
    const steps = job.rows[0].steps || [];
    const jobExecutor = require('../services/jobExecutor');
    jobExecutor.executeJob(runId, req.params.id, userId, steps, job.rows[0].state || {}).catch(err => {
      log.warn('[Jobs] Background execution error', { runId, error: err.message });
    });

    await require('../services/creditService').meterAndCharge(userId, 'compute', 1, { service: 'jobs' });
    res.json({ run: { id: runId, status: 'running', steps: steps.length } });
  } catch (e) {
    sendError(res, e, 'jobsRoutes');
  }
});

// Pause/resume
router.post('/:id/pause', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  try {
    const r = await db.query(
      `UPDATE user_jobs SET status = CASE WHEN status='idle' OR status='running' THEN 'paused' ELSE 'idle' END, updated_at=NOW()
       WHERE id=$1 AND user_id=$2 RETURNING id, status`,
      [req.params.id, userId]
    );
    if (!r.rows[0]) return res.status(404).json({ error: 'Job not found' });
    res.json({ job: r.rows[0] });
  } catch (e) {
    sendError(res, e, 'jobsRoutes');
  }
});

// Run history
router.get('/:id/runs', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  try {
    const r = await db.query(
      `SELECT id, status, steps_executed, error, started_at, completed_at
       FROM job_runs WHERE job_id=$1 AND user_id=$2 ORDER BY started_at DESC LIMIT 20`,
      [req.params.id, userId]
    );
    res.json({ runs: r.rows });
  } catch (e) {
    sendError(res, e, 'jobsRoutes');
  }
});

module.exports = router;

/**
 * POST /api/jobs/:id/webhook — Public webhook trigger (no auth, uses job-specific secret)
 * Trigger a job externally via: POST https://api.genofx.com/api/jobs/{id}/webhook?secret={job_webhook_secret}
 */
router.post('/:id/webhook', async (req, res) => {
  const secret = req.query.secret || req.headers['x-webhook-secret'];
  if (!secret) return res.status(401).json({ error: 'Missing webhook secret' });

  try {
    const job = await db.query(`SELECT * FROM user_jobs WHERE id=$1`, [req.params.id]);
    if (!job.rows[0]) return res.status(404).json({ error: 'Job not found' });

    // Verify secret (stored as env in job state or as id prefix)
    const expectedSecret = job.rows[0].id.split('-')[0]; // Simple: first UUID segment as secret
    if (secret !== expectedSecret && secret !== job.rows[0].id) {
      return res.status(403).json({ error: 'Invalid webhook secret' });
    }

    const userId = job.rows[0].user_id;
    const runId = require('uuid').v4();
    await db.query(`INSERT INTO job_runs (id, job_id, user_id, status) VALUES ($1,$2,$3,'running')`, [runId, req.params.id, userId]);
    await db.query(`UPDATE user_jobs SET status='running', total_runs=total_runs+1, last_run_at=NOW() WHERE id=$1`, [req.params.id]);

    const jobExecutor = require('../services/jobExecutor');
    const steps = job.rows[0].steps || [];
    const state = { ...job.rows[0].state, webhook_payload: req.body };
    jobExecutor.executeJob(runId, req.params.id, userId, steps, state).catch(() => {});

    await require('../services/creditService').meterAndCharge(userId, 'compute', 1, { service: 'jobs' });
    res.json({ triggered: true, runId });
  } catch (e) {
    sendError(res, e, 'jobsRoutes');
  }
});
