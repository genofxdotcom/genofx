/**
 * Build minutes usage for Settings → Usage.
 * Same numbers billing uses: each finished build records its rounded minutes in service_usage (meter build_minutes),
 * the plan gives a monthly free allowance, and minutes past it are charged from credits (hosting_build rate).
 */
const express = require('express');
const db = require('../config/db');
const { requireAuth } = require('../middleware/auth');
const { PLAN_LIMITS } = require('../config/plans');
const { METER_RATES } = require('../services/creditService');

const router = express.Router();

router.get('/builds', requireAuth, async (req, res) => {
  try {
    const userId = String(req.user.sub || req.user.id);
    const u = await db.query(`SELECT plan FROM users WHERE id::text = $1 OR cognito_username = $1 LIMIT 1`, [userId]);
    const plan = u.rows[0]?.plan || 'free';
    const limits = PLAN_LIMITS[plan] || PLAN_LIMITS.free;
    const freeMinutes = limits.build_minutes_monthly ?? 0;
    const rate = METER_RATES.hosting_build;                  // { cents_per_unit: 1, unit_size: 1 } = 1 cent per minute

    const used = await db.query(
      `SELECT COALESCE(SUM(amount),0)::float AS minutes FROM service_usage
        WHERE user_id = $1 AND meter = 'build_minutes' AND date >= date_trunc('month', CURRENT_DATE)`, [userId]);
    const usedMinutes = used.rows[0].minutes;
    const billableMinutes = Math.max(0, usedMinutes - (freeMinutes === Infinity ? usedMinutes : freeMinutes));

    const recent = await db.query(
      `SELECT id, target_type, status, branch, duration_seconds, created_at, completed_at
         FROM builds WHERE user_id = $1 AND target_type IS NOT NULL
        ORDER BY created_at DESC LIMIT 10`, [userId]);

    res.json({
      plan,
      monthMinutesUsed: Math.round(usedMinutes * 100) / 100,
      freeMinutes: freeMinutes === Infinity ? null : freeMinutes,
      billableMinutes: Math.round(billableMinutes * 100) / 100,
      rate: { centsPerMinute: rate.cents_per_unit, label: '$0.01 per build minute past the free allowance' },
      chargedCentsThisMonth: Math.ceil(billableMinutes * rate.cents_per_unit),
      buildTimeLimitMinutes: 15,
      recent: recent.rows,
    });
  } catch (e) {
    res.status(500).json({ error: 'Could not load build usage' });
  }
});

module.exports = router;
