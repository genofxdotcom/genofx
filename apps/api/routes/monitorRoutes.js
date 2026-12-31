const { sendError } = require('../utils/sendError');
/**
 * Monitor Routes — real-time node/container metrics + logs + deploys + alerts
 * All endpoints require admin JWT.
 */
const express = require('express');
const router = express.Router();
const db = require('../config/db');
const monitor = require('../services/monitorService');
const { log } = require('../utils/logger');
const { decrypt } = require('../utils/encrypt');
const requireAdmin = require('../middleware/requireAdmin');

// ── PHASE 1: NODE METRICS ─────────────────────────────────────────

// GET /api/monitor/nodes — list active nodes with latest metrics
router.get('/nodes', requireAdmin, async (req, res) => {
  try {
    const { rows: nodes } = await db.query(
      `SELECT id, name, status, ram_total_mb, ram_committed_mb, coolify_url, created_at
       FROM hosting_nodes WHERE status='active' ORDER BY created_at DESC`
    );
    const withMetrics = await Promise.all(nodes.map(async n => {
      const { rows: metrics } = await db.query(
        `SELECT metric_name, value FROM hosting_metrics
         WHERE node_id=$1 AND recorded_at = (SELECT MAX(recorded_at) FROM hosting_metrics WHERE node_id=$1)`,
        [n.id]
      );
      const m = Object.fromEntries(metrics.map(r => [r.metric_name, Number(r.value)]));
      return { ...n, metrics: {
        running: m.containers_running || 0, restarting: m.containers_restarting || 0,
        exited: m.containers_exited || 0, ram_used: m.ram_used_mb || 0, apps: m.apps_total || 0,
      }};
    }));
    res.json({ nodes: withMetrics });
  } catch (e) { sendError(res, e, 'monitorRoutes'); }
});

// GET /api/monitor/node/:id/metrics — time-series
router.get('/node/:id/metrics', requireAdmin, async (req, res) => {
  try {
    const rows = await monitor.getMetrics(req.params.id, { metric: req.query.metric, range: req.query.range || '1h' });
    res.json({ metrics: rows });
  } catch (e) { sendError(res, e, 'monitorRoutes'); }
});

// GET /api/monitor/node/:id/containers — live container list
router.get('/node/:id/containers', requireAdmin, async (req, res) => {
  try {
    const { rows } = await db.query("SELECT id, coolify_url, coolify_token FROM hosting_nodes WHERE id=$1", [req.params.id]);
    if (!rows[0]) return res.status(404).json({ error: 'Node not found' });
    const containers = await monitor.getContainers(rows[0]);
    res.json({ containers });
  } catch (e) { sendError(res, e, 'monitorRoutes'); }
});

// POST /api/monitor/collect — trigger manual collection
router.post('/collect', requireAdmin, async (req, res) => {
  try { await monitor.collectAll(); res.json({ ok: true }); }
  catch (e) { sendError(res, e, 'monitorRoutes'); }
});

// ── PHASE 2: LOGS ─────────────────────────────────────────────────

// GET /api/monitor/node/:nodeId/logs/:appUuid — container logs
router.get('/node/:nodeId/logs/:appUuid', requireAdmin, async (req, res) => {
  try {
    const { rows } = await db.query("SELECT id, coolify_url, coolify_token FROM hosting_nodes WHERE id=$1", [req.params.nodeId]);
    if (!rows[0]) return res.status(404).json({ error: 'Node not found' });
    const lines = Math.min(1000, parseInt(req.query.lines) || 100);
    const logs = await monitor.getContainerLogs(rows[0], req.params.appUuid, lines);
    res.json({ logs });
  } catch (e) { sendError(res, e, 'monitorRoutes'); }
});

// ── PHASE 2: DEPLOY TIMELINE ──────────────────────────────────────

// GET /api/monitor/app/:appId/deploys — deploy history
router.get('/app/:appId/deploys', requireAdmin, async (req, res) => {
  try {
    const rows = await monitor.getDeploys(req.params.appId, parseInt(req.query.limit) || 50);
    res.json({ deploys: rows });
  } catch (e) { sendError(res, e, 'monitorRoutes'); }
});

// ── PHASE 3: ALERTS ─────────────────────────────────────────────────

// GET /api/monitor/alerts — list alert rules with current firing status
router.get('/alerts', requireAdmin, async (req, res) => {
  try {
    // Use node name from join
    const { rows } = await db.query(
      `SELECT r.*, n.name as node_name,
        (SELECT status FROM hosting_alert_history WHERE rule_id=r.id ORDER BY fired_at DESC LIMIT 1) as latest_status
       FROM hosting_alert_rules r
       JOIN hosting_nodes n ON r.node_id=n.id
       WHERE r.node_id IN (SELECT id FROM hosting_nodes WHERE status='active')
       ORDER BY r.enabled DESC, r.created_at DESC`
    );
    res.json({ rules: rows });
  } catch (e) { sendError(res, e, 'monitorRoutes'); }
});

// POST /api/monitor/alerts — create alert rule
router.post('/alerts', requireAdmin, async (req, res) => {
  try {
    const { node_id, metric_name, operator, threshold, window_seconds } = req.body;
    if (!node_id || !metric_name || !operator || threshold === undefined) {
      return res.status(400).json({ error: 'node_id, metric_name, operator, threshold required' });
    }
    const { rows } = await db.query(
      `INSERT INTO hosting_alert_rules (node_id, metric_name, operator, threshold, window_seconds) VALUES ($1,$2,$3,$4,$5) RETURNING *`,
      [node_id, metric_name, operator, threshold, window_seconds || 300]
    );
    res.json({ rule: rows[0] });
  } catch (e) { sendError(res, e, 'monitorRoutes'); }
});

// DELETE /api/monitor/alerts/:id — disable/delete alert rule
router.delete('/alerts/:id', requireAdmin, async (req, res) => {
  try {
    await db.query("DELETE FROM hosting_alert_rules WHERE id=$1", [req.params.id]);
    res.json({ ok: true });
  } catch (e) { sendError(res, e, 'monitorRoutes'); }
});

// PATCH /api/monitor/alerts/:id — toggle enabled
router.patch('/alerts/:id', requireAdmin, async (req, res) => {
  try {
    const { enabled } = req.body;
    const { rows } = await db.query(
      "UPDATE hosting_alert_rules SET enabled=$1 WHERE id=$2 RETURNING *",
      [enabled, req.params.id]
    );
    res.json({ rule: rows[0] });
  } catch (e) { sendError(res, e, 'monitorRoutes'); }
});

// GET /api/monitor/alerts/history — alert history (last 50)
router.get('/alerts/history', requireAdmin, async (req, res) => {
  try {
    const { rows } = await db.query(
      `SELECT h.*, r.metric_name, r.operator, r.threshold, n.name as node_name
       FROM hosting_alert_history h
       JOIN hosting_alert_rules r ON h.rule_id=r.id
       JOIN hosting_nodes n ON h.node_id=n.id
       ORDER BY h.fired_at DESC LIMIT 50`
    );
    res.json({ history: rows });
  } catch (e) { sendError(res, e, 'monitorRoutes'); }
});

// POST /api/monitor/alerts/eval — trigger manual alert evaluation
router.post('/alerts/eval', requireAdmin, async (req, res) => {
  try { await monitor.evaluateAlerts(); res.json({ ok: true }); }
  catch (e) { sendError(res, e, 'monitorRoutes'); }
});

module.exports = router;
