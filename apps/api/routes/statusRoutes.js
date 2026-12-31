const { sendError } = require('../utils/sendError');
/**
 * Status Routes — Office Digital Hub API
 *
 * All endpoints return JSON suitable for embedding in Notion
 * (via Notion embed blocks or synced databases).
 * Admin-scoped by default; some may be opened to dashboards later.
 */
const express = require('express');
const router = express.Router();
const status = require('../services/statusService');

const requireAdmin = require('../middleware/requireAdmin');

// ─── Health: GET /api/status/health ──────────────────────────────────────────
// PUBLIC endpoint — used by external uptime monitors, load-balancer health checks,
// and CF status page embeds.  Must return 200 when the API process is alive.
router.get('/health', async (req, res) => {
  try {
    const data = await status.getSystemHealth();
    res.json(data);
  } catch (e) {
    sendError(res, e, 'statusRoutes');
  }
});

// ─── Business: GET /api/status/business ─────────────────────────────────────
router.get('/business', requireAdmin, async (req, res) => {
  try {
    const data = await status.getBusinessKPIs();
    res.json(data);
  } catch (e) {
    sendError(res, e, 'statusRoutes');
  }
});

// ─── Hosting: GET /api/status/hosting ───────────────────────────────────────
router.get('/hosting', requireAdmin, async (req, res) => {
  try {
    const data = await status.getHostingFleet();
    res.json(data);
  } catch (e) {
    sendError(res, e, 'statusRoutes');
  }
});

// ─── Revenue: GET /api/status/revenue ───────────────────────────────────────
router.get('/revenue', requireAdmin, async (req, res) => {
  try {
    const data = await status.getPolarRevenue();
    res.json(data);
  } catch (e) {
    sendError(res, e, 'statusRoutes');
  }
});

// ─── Costs: GET /api/status/costs ───────────────────────────────────────────
router.get('/costs', requireAdmin, async (req, res) => {
  try {
    const data = await status.getAwsCosts();
    res.json(data);
  } catch (e) {
    sendError(res, e, 'statusRoutes');
  }
});

// ─── Office Snapshot: GET /api/status/snapshot ──────────────────────────────
// Combines ALL metrics into one JSON — ideal for Notion embed daily digest.
router.get('/snapshot', requireAdmin, async (req, res) => {
  try {
    const data = await status.getOfficeSnapshot();
    res.json(data);
  } catch (e) {
    sendError(res, e, 'statusRoutes');
  }
});

// ─── Trends ────────────────────────────────────────────────────────────────
// GET /api/status/trends/signups?days=30
// GET /api/status/trends/revenue?days=30
// GET /api/status/trends/errors?days=7

router.get('/trends/signups', requireAdmin, async (req, res) => {
  try {
    const days = Math.min(parseInt(req.query.days || '30', 10), 365);
    const data = await status.getSignupTrend(days);
    res.json({ days, data });
  } catch (e) {
    sendError(res, e, 'statusRoutes');
  }
});

router.get('/trends/revenue', requireAdmin, async (req, res) => {
  try {
    const days = Math.min(parseInt(req.query.days || '30', 10), 365);
    const data = await status.getRevenueTrend(days);
    res.json({ days, data });
  } catch (e) {
    sendError(res, e, 'statusRoutes');
  }
});

router.get('/trends/errors', requireAdmin, async (req, res) => {
  try {
    const days = Math.min(parseInt(req.query.days || '7', 10), 365);
    const data = await status.getErrorTrend(days);
    res.json({ days, data });
  } catch (e) {
    sendError(res, e, 'statusRoutes');
  }
});

// ─── Combined Dashboard: GET /api/status/dashboard ─────────────────────────
// Returns the exact data structure the CMS Analytics page needs.
router.get('/dashboard', requireAdmin, async (req, res) => {
  try {
    const [health, business, hosting, revenue, costs] = await Promise.allSettled([
      status.getSystemHealth(),
      status.getBusinessKPIs(),
      status.getHostingFleet(),
      status.getPolarRevenue(),
      status.getAwsCosts(),
    ]);

    res.json({
      generated_at: new Date().toISOString(),
      status: {
        overall: health.status === 'fulfilled' ? health.value.overall : 'unknown',
        latency_ms: health.status === 'fulfilled'
          ? Object.values(health.value.services).reduce((s, svc) => s + (svc.latency_ms || 0), 0) / Object.keys(health.value.services).length
          : null,
      },
      kpi: {
        total_users: business.status === 'fulfilled' ? business.value.users.total : null,
        total_functions: business.status === 'fulfilled' ? business.value.assets.functions : null,
        total_sites: business.status === 'fulfilled' ? business.value.assets.sites : null,
        hosting_apps: business.status === 'fulfilled' ? business.value.assets.hosting_apps : null,
        credits_30d_usd: business.status === 'fulfilled' ? business.value.revenue.credits_30d_usd : null,
        mrr_usd: revenue.status === 'fulfilled' ? revenue.value.mrr_usd : null,
        aws_cost: costs.status === 'fulfilled' ? costs.value.total : null,
      },
      hosting: hosting.status === 'fulfilled' ? hosting.value : null,
    });
  } catch (e) {
    sendError(res, e, 'statusRoutes');
  }
});

module.exports = router;
