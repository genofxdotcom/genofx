const { sendError } = require('../utils/sendError');
/**
 * Workflows — Visual automation builder (n8n-style)
 *
 * CRUD:
 *   GET    /api/workflows              — list user's workflows
 *   POST   /api/workflows              — create workflow
 *   GET    /api/workflows/:id          — get workflow detail
 *   PUT    /api/workflows/:id          — update workflow (nodes, edges, config)
 *   DELETE /api/workflows/:id          — delete workflow
 *   PATCH  /api/workflows/:id/status   — activate/pause workflow
 *
 * Execution:
 *   POST   /api/workflows/:id/run      — manual trigger
 *   GET    /api/workflows/:id/runs     — list executions
 *   GET    /api/workflows/:id/runs/:runId — get run detail with node logs
 *
 * Webhook (public, no auth):
 *   POST   /api/workflows/webhook/:id  — webhook trigger entry
 */

const express = require('express');
const router = express.Router();
const { requireAuth } = require('../middleware/auth');
const db = require('../config/db');
const meter = require('../services/meterService');
const { log } = require('../utils/logger');

// Lazy-load engine to avoid circular deps
let engine;
function getEngine() {
  if (!engine) engine = require('../services/workflowEngine');
  return engine;
}

// ─── List workflows ──────────────────────────────────────────────────────────
router.get('/', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  try {
    const r = await db.query(
      `SELECT id, name, description, trigger_type, status, run_count, last_run_at, created_at, updated_at
       FROM user_workflows WHERE user_id=$1 ORDER BY updated_at DESC`,
      [userId]
    );
    res.json({ workflows: r.rows });
  } catch (e) {
    sendError(res, e, 'workflowRoutes');
  }
});

// ─── Get workflow detail ─────────────────────────────────────────────────────
router.get('/:id', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  try {
    const r = await db.query(
      `SELECT * FROM user_workflows WHERE id=$1 AND user_id=$2`,
      [req.params.id, userId]
    );
    if (!r.rows[0]) return res.status(404).json({ error: 'Workflow not found' });
    res.json({ workflow: r.rows[0] });
  } catch (e) {
    sendError(res, e, 'workflowRoutes');
  }
});

// ─── Create workflow ─────────────────────────────────────────────────────────
router.post('/', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  const { name, description, nodes, edges, trigger_type, trigger_config } = req.body;

  if (!name) return res.status(400).json({ error: 'name is required' });

  try {
    const r = await db.query(
      `INSERT INTO user_workflows (user_id, name, description, nodes, edges, trigger_type, trigger_config)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [
        userId,
        name,
        description || null,
        JSON.stringify(nodes || []),
        JSON.stringify(edges || []),
        trigger_type || 'manual',
        JSON.stringify(trigger_config || {}),
      ]
    );
    res.status(201).json({ workflow: r.rows[0] });
  } catch (e) {
    sendError(res, e, 'workflowRoutes');
  }
});

// ─── Update workflow ─────────────────────────────────────────────────────────
router.put('/:id', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  const { name, description, nodes, edges, trigger_type, trigger_config } = req.body;

  try {
    const existing = await db.query(`SELECT id FROM user_workflows WHERE id=$1 AND user_id=$2`, [req.params.id, userId]);
    if (!existing.rows[0]) return res.status(404).json({ error: 'Workflow not found' });

    const r = await db.query(
      `UPDATE user_workflows SET
        name = COALESCE($3, name),
        description = COALESCE($4, description),
        nodes = COALESCE($5, nodes),
        edges = COALESCE($6, edges),
        trigger_type = COALESCE($7, trigger_type),
        trigger_config = COALESCE($8, trigger_config),
        updated_at = NOW()
       WHERE id=$1 AND user_id=$2 RETURNING *`,
      [
        req.params.id,
        userId,
        name || null,
        description !== undefined ? description : null,
        nodes ? JSON.stringify(nodes) : null,
        edges ? JSON.stringify(edges) : null,
        trigger_type || null,
        trigger_config ? JSON.stringify(trigger_config) : null,
      ]
    );
    res.json({ workflow: r.rows[0] });
  } catch (e) {
    sendError(res, e, 'workflowRoutes');
  }
});

// ─── Delete workflow ─────────────────────────────────────────────────────────
router.delete('/:id', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  try {
    const r = await db.query(`DELETE FROM user_workflows WHERE id=$1 AND user_id=$2 RETURNING id`, [req.params.id, userId]);
    if (!r.rows[0]) return res.status(404).json({ error: 'Workflow not found' });
    res.json({ deleted: true });
  } catch (e) {
    sendError(res, e, 'workflowRoutes');
  }
});

// ─── Activate / Pause ────────────────────────────────────────────────────────
router.patch('/:id/status', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  const { status } = req.body; // 'active' | 'paused' | 'draft'
  if (!['active', 'paused', 'draft'].includes(status)) {
    return res.status(400).json({ error: 'status must be active, paused, or draft' });
  }
  try {
    const r = await db.query(
      `UPDATE user_workflows SET status=$3, updated_at=NOW() WHERE id=$1 AND user_id=$2 RETURNING id, status`,
      [req.params.id, userId, status]
    );
    if (!r.rows[0]) return res.status(404).json({ error: 'Workflow not found' });
    res.json({ workflow: r.rows[0] });
  } catch (e) {
    sendError(res, e, 'workflowRoutes');
  }
});

// ─── Manual run ──────────────────────────────────────────────────────────────
router.post('/:id/run', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  const { input } = req.body;

  try {
    // Check compute limit
    const check = await meter.checkLimit(userId, 'compute', 1);
    if (!check.allowed) {
      return res.status(402).json({ error: 'You have used the free compute allowance and have no credits. Add credits to keep running workflows.', code: 'free_limit_no_credits', usage: check });
    }

    const wf = await db.query(`SELECT * FROM user_workflows WHERE id=$1 AND user_id=$2`, [req.params.id, userId]);
    if (!wf.rows[0]) return res.status(404).json({ error: 'Workflow not found' });

    const workflow = wf.rows[0];
    const run = await getEngine().execute(workflow, { type: 'manual', data: input || {} });
    // Workflow runs were never metered at all (gate only) - they now count against the allowance and bill the overage.
    await require('../services/creditService').meterAndCharge(userId, 'compute', 1, { service: 'workflows' }).catch(() => {});

    res.json({ run });
  } catch (e) {
    log('error', `[workflow-run] ${req.params.id}: ${e.message}`);
    sendError(res, e, 'workflowRoutes');
  }
});

// ─── List runs ───────────────────────────────────────────────────────────────
router.get('/:id/runs', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  const limit = Math.min(parseInt(req.query.limit) || 50, 200);
  try {
    const r = await db.query(
      `SELECT id, status, trigger_type, duration_ms, compute_units, error, started_at, completed_at
       FROM workflow_runs WHERE workflow_id=$1 AND user_id=$2 ORDER BY started_at DESC LIMIT $3`,
      [req.params.id, userId, limit]
    );
    res.json({ runs: r.rows });
  } catch (e) {
    res.json({ runs: [] });
  }
});

// ─── Get run detail ──────────────────────────────────────────────────────────
router.get('/:id/runs/:runId', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  try {
    const run = await db.query(
      `SELECT * FROM workflow_runs WHERE id=$1 AND workflow_id=$2 AND user_id=$3`,
      [req.params.runId, req.params.id, userId]
    );
    if (!run.rows[0]) return res.status(404).json({ error: 'Run not found' });

    const logs = await db.query(
      `SELECT * FROM workflow_node_logs WHERE run_id=$1 ORDER BY started_at ASC`,
      [req.params.runId]
    );

    res.json({ run: run.rows[0], node_logs: logs.rows });
  } catch (e) {
    sendError(res, e, 'workflowRoutes');
  }
});

// ─── Webhook trigger (PUBLIC — no auth) ──────────────────────────────────────
router.post('/webhook/:id', async (req, res) => {
  try {
    const wf = await db.query(
      `SELECT * FROM user_workflows WHERE id=$1 AND status='active' AND trigger_type='webhook'`,
      [req.params.id]
    );
    if (!wf.rows[0]) return res.status(404).json({ error: 'Workflow not found or inactive' });

    const workflow = wf.rows[0];

    // Rate limit: 60 req/min per workflow
    const recentRuns = await db.query(
      `SELECT count(*) as cnt FROM workflow_runs WHERE workflow_id=$1 AND started_at > NOW() - INTERVAL '1 minute'`,
      [req.params.id]
    );
    if (parseInt(recentRuns.rows[0].cnt) >= 60) {
      return res.status(429).json({ error: 'Rate limit exceeded (60/min)' });
    }

    // Check user compute limit
    const check = await meter.checkLimit(workflow.user_id, 'compute', 1);
    if (!check.allowed) {
      return res.status(402).json({ error: 'Owner has no free compute or credits left', code: 'free_limit_no_credits' });
    }

    const triggerData = {
      method: req.method,
      headers: req.headers,
      body: req.body,
      query: req.query,
    };

    const run = await getEngine().execute(workflow, { type: 'webhook', data: triggerData });
    await require('../services/creditService').meterAndCharge(workflow.user_id, 'compute', 1, { service: 'workflows' }).catch(() => {});   // the OWNER pays for webhook triggers

    res.json({ run_id: run.id, status: run.status });
  } catch (e) {
    log('error', `[workflow-webhook] ${req.params.id}: ${e.message}`);
    res.status(500).json({ error: 'Workflow execution failed' });
  }
});

module.exports = router;
