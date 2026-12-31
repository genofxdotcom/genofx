const { sendError } = require('../utils/sendError');
/**
 * Notion Routes — Office Digital Hub Data Bridge
 *
 * All endpoints return Notion-formatted JSON. An external sync automation
 * (Cloudflare Worker or scheduled backend job) calls these and writes to
 * Notion pages/databases via the Notion API.
 *
 * Auth: admin JWT (same as /api/admin/*)
 */
const express = require('express');
const router = express.Router();
const bridge = require('../services/notionBridgeService');

const requireAdmin = require('../middleware/requireAdmin');

// ─── GET /api/notion/business ────────────────────────────────────────────────
router.get('/business', requireAdmin, async (req, res) => {
  try { res.json({ rows: await bridge.getBusinessKpiRows() }); }
  catch (e) { sendError(res, e, 'notionRoutes'); }
});

// ─── GET /api/notion/fleet ─────────────────────────────────────────────────
router.get('/fleet', requireAdmin, async (req, res) => {
  try { res.json({ rows: await bridge.getHostingFleetRows() }); }
  catch (e) { sendError(res, e, 'notionRoutes'); }
});

// ─── GET /api/notion/apps ──────────────────────────────────────────────────
router.get('/apps', requireAdmin, async (req, res) => {
  try { res.json({ rows: await bridge.getHostedAppsRows() }); }
  catch (e) { sendError(res, e, 'notionRoutes'); }
});

// ─── GET /api/notion/finance ───────────────────────────────────────────────
router.get('/finance', requireAdmin, async (req, res) => {
  try { res.json({ rows: await bridge.getFinanceRows() }); }
  catch (e) { sendError(res, e, 'notionRoutes'); }
});

// ─── GET /api/notion/health ────────────────────────────────────────────────
router.get('/health', requireAdmin, async (req, res) => {
  try { res.json({ rows: await bridge.getHealthRows() }); }
  catch (e) { sendError(res, e, 'notionRoutes'); }
});

// ─── GET /api/notion/content ───────────────────────────────────────────────
router.get('/content', requireAdmin, async (req, res) => {
  try { res.json({ rows: await bridge.getContentCalendarRows() }); }
  catch (e) { sendError(res, e, 'notionRoutes'); }
});

// ─── GET /api/notion/feedback ────────────────────────────────────────────────
router.get('/feedback', requireAdmin, async (req, res) => {
  try { res.json({ rows: await bridge.getFeedbackRows() }); }
  catch (e) { sendError(res, e, 'notionRoutes'); }
});

// ─── GET /api/notion/trends ────────────────────────────────────────────────
router.get('/trends', requireAdmin, async (req, res) => {
  try {
    const days = Math.min(parseInt(req.query.days || '30', 10), 365);
    res.json({ days, data: await bridge.getUsageTrends(days) });
  } catch (e) { sendError(res, e, 'notionRoutes'); }
});

// ─── GET /api/notion/sync ── FULL PAYLOAD ──────────────────────────────────
// Returns ALL databases + charts in one call — use this for automated sync.
router.get('/sync', requireAdmin, async (req, res) => {
  try { res.json(await bridge.getFullNotionPayload()); }
  catch (e) { sendError(res, e, 'notionRoutes'); }
});

module.exports = router;
