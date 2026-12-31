const { sendError } = require('../utils/sendError');
/**
 * Abuse reports — intake (public) and the admin queue.
 *   POST /api/abuse/report                 public intake: { target, reason, email? }
 *   GET  /api/admin/abuse?status=open     admin queue (requireAdmin)
 *   PUT  /api/admin/abuse/:id             admin action: { status: 'reviewing'|'actioned'|'dismissed', note? }
 *
 * `target` is whatever the reporter saw: a site URL, a function URL, a hostname, or a user email/username.
 * Reports never auto-suspend anything; an admin decides.
 */
const express = require('express');
const rateLimit = require('express-rate-limit');
const db = require('../config/db');
const { log } = require('../utils/logger');
const requireAdmin = require('../middleware/requireAdmin');

const publicRouter = express.Router();
const adminRouter = express.Router();

const intakeLimit = rateLimit({ windowMs: 60 * 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many reports from this address. Try again later.' } });

let ready = null;
function ensureTable() {
  if (!ready) ready = db.query(`
    CREATE TABLE IF NOT EXISTS abuse_reports (
      id BIGSERIAL PRIMARY KEY,
      target TEXT NOT NULL,
      reason TEXT NOT NULL,
      reporter_email TEXT,
      status TEXT NOT NULL DEFAULT 'open',
      admin_note TEXT,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_abuse_reports_status ON abuse_reports (status, created_at DESC);
  `).catch(e => { ready = null; throw e; });
  return ready;
}

publicRouter.post('/report', intakeLimit, async (req, res) => {
  const { target, reason, email } = req.body || {};
  const t = String(target || '').trim().slice(0, 500);
  const r = String(reason || '').trim().slice(0, 4000);
  if (!t || !r) return res.status(400).json({ error: 'target and reason are required' });
  const e = email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email)) ? String(email).slice(0, 200) : null;
  try {
    await ensureTable();
    const ins = await db.query(`INSERT INTO abuse_reports (target, reason, reporter_email) VALUES ($1,$2,$3) RETURNING id`, [t, r, e]);
    log.info('[abuse] report received', { id: ins.rows[0].id });
    res.status(201).json({ received: true, id: ins.rows[0].id, message: 'Thanks. We review every report.' });
  } catch (err) { res.status(500).json({ error: 'Could not record the report. Please email security@genofx.com.' }); }
});

adminRouter.get('/', requireAdmin, async (req, res) => {
  const status = ['open', 'reviewing', 'actioned', 'dismissed'].includes(req.query.status) ? req.query.status : null;
  try {
    await ensureTable();
    const rows = await db.query(
      `SELECT id, target, reason, reporter_email, status, admin_note, created_at, updated_at
         FROM abuse_reports ${status ? 'WHERE status = $1' : ''} ORDER BY created_at DESC LIMIT 200`,
      status ? [status] : []);
    const counts = await db.query(`SELECT status, COUNT(*)::int AS n FROM abuse_reports GROUP BY status`);
    res.json({ reports: rows.rows, counts: Object.fromEntries(counts.rows.map(c => [c.status, c.n])) });
  } catch (err) { sendError(res, err, 'abuseRoutes'); }
});

adminRouter.put('/:id', requireAdmin, async (req, res) => {
  const { status, note } = req.body || {};
  if (!['reviewing', 'actioned', 'dismissed'].includes(status)) return res.status(400).json({ error: "status must be 'reviewing', 'actioned' or 'dismissed'" });
  try {
    await ensureTable();
    const r = await db.query(
      `UPDATE abuse_reports SET status=$2, admin_note=COALESCE($3, admin_note), updated_at=NOW() WHERE id=$1 RETURNING id, status, admin_note`,
      [req.params.id, status, note ? String(note).slice(0, 2000) : null]);
    if (!r.rows[0]) return res.status(404).json({ error: 'Report not found' });
    res.json({ report: r.rows[0] });
  } catch (err) { sendError(res, err, 'abuseRoutes'); }
});

module.exports = { publicRouter, adminRouter };
