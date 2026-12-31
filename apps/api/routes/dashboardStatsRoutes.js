/**
 * Dashboard Stats API — Real usage data for the homepage analytics widgets
 * 
 * GET /api/dashboard/stats
 * Returns: compute hours, session counts, 7-day chart data, 24h session activity, 30-day heatmap
 */
const express = require('express');
const router = express.Router();
const db = require('../config/db');
const { authenticateToken } = require('../middleware/auth');

router.get('/stats', authenticateToken, async (req, res) => {
  try {
    const userId = req.user.sub || req.user.id;

    // Resolve all possible user_id values stored for this user.
    // Sessions may be stored with cognito_username (UUID string) OR integer id.
    // We query both to handle any mismatch.
    let userIds = [userId];
    try {
      const userRow = await db.query(
        `SELECT id, cognito_username FROM users WHERE cognito_username = $1 OR id::text = $1 LIMIT 1`,
        [String(userId)]
      );
      if (userRow.rows[0]) {
        const u = userRow.rows[0];
        userIds = [...new Set([userId, String(u.id), u.cognito_username].filter(Boolean))];
      }
    } catch { /* non-fatal — continue with original userId */ }

    const idsPlaceholders = userIds.map((_, i) => `$${i + 1}`).join(', ');

    // 1. Total compute hours this month — all non-failed sessions
    const computeResult = await db.query(
      `SELECT COALESCE(SUM(
        EXTRACT(EPOCH FROM (COALESCE(stopped_at, NOW()) - started_at)) / 3600
      ), 0) as total_hours
       FROM software_sessions
       WHERE user_id IN (${idsPlaceholders})
         AND started_at IS NOT NULL
         AND started_at >= date_trunc('month', NOW())`,
      userIds
    );
    const computeHours = Math.round((parseFloat(computeResult.rows[0]?.total_hours) || 0) * 10) / 10;

    // 2. Total sessions this month
    const sessionsResult = await db.query(
      `SELECT COUNT(*) as cnt FROM software_sessions
       WHERE user_id IN (${idsPlaceholders}) AND created_at >= date_trunc('month', NOW())`,
      userIds
    );
    const totalSessions = parseInt(sessionsResult.rows[0]?.cnt || '0', 10);

    // 3. Compute chart — last 7 days (hours per day), all sessions
    const chartResult = await db.query(
      `SELECT
         date_trunc('day', started_at)::date as day,
         COALESCE(SUM(EXTRACT(EPOCH FROM (COALESCE(stopped_at, NOW()) - started_at)) / 3600), 0) as hours,
         COUNT(*) as sessions
       FROM software_sessions
       WHERE user_id IN (${idsPlaceholders})
         AND started_at IS NOT NULL
         AND started_at >= NOW() - INTERVAL '7 days'
       GROUP BY day
       ORDER BY day`,
      userIds
    );

    // Fill 7 days
    const computeChart = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const dateStr = d.toISOString().split('T')[0];
      const dayLabel = d.toLocaleDateString('en', { weekday: 'short' });
      const match = chartResult.rows.find(r => r.day === dateStr);
      computeChart.push({
        date: dayLabel,
        hours: Math.round((parseFloat(match?.hours) || 0) * 10) / 10,
        sessions: parseInt(match?.sessions || '0', 10),
      });
    }

    // 4. Session activity — 24h breakdown (sessions per hour today)
    const hourlyResult = await db.query(
      `SELECT EXTRACT(HOUR FROM started_at) as hr, COUNT(*) as cnt
       FROM software_sessions
       WHERE user_id IN (${idsPlaceholders})
         AND started_at >= date_trunc('day', NOW())
       GROUP BY hr
       ORDER BY hr`,
      userIds
    );
    const sessionActivity = [];
    for (let i = 0; i < 24; i++) {
      const match = hourlyResult.rows.find(r => parseInt(r.hr) === i);
      sessionActivity.push({
        hour: `${i.toString().padStart(2, '0')}:00`,
        sessions: parseInt(match?.cnt || '0', 10),
      });
    }

    // 5. Activity heatmap — last 30 days (sessions per day)
    const heatmapResult = await db.query(
      `SELECT date_trunc('day', created_at)::date as day, COUNT(*) as cnt
       FROM software_sessions
       WHERE user_id IN (${idsPlaceholders})
         AND created_at >= NOW() - INTERVAL '30 days'
       GROUP BY day
       ORDER BY day`,
      userIds
    );
    const heatmap = [];
    for (let i = 29; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const dateStr = d.toISOString().split('T')[0];
      const match = heatmapResult.rows.find(r => r.day === dateStr);
      heatmap.push({
        day: 30 - i,
        value: parseInt(match?.cnt || '0', 10),
      });
    }

    res.json({
      computeHours,
      totalSessions,
      computeChart,
      sessionActivity,
      heatmap,
    });
  } catch (error) {
    console.error('[DashboardStats] Error:', error.message);
    // Return empty stats gracefully instead of 500
    res.json({
      computeHours: 0,
      totalSessions: 0,
      computeChart: [],
      sessionActivity: [],
      heatmap: [],
    });
  }
});

module.exports = router;

// GET /api/dashboard/usage-chart — daily credit usage for last 7 days
router.get('/usage-chart', authenticateToken, async (req, res) => {
  try {
    const userId = req.user.sub || req.user.id;
    const days = parseInt(req.query.days) || 7;

    const result = await db.query(
      `SELECT DATE(created_at) as date, SUM(ABS(amount_cents)) as total_cents
       FROM credit_transactions
       WHERE user_id = $1 AND type = 'usage' AND created_at >= NOW() - INTERVAL '${days} days'
       GROUP BY DATE(created_at) ORDER BY date ASC`,
      [userId]
    );

    // Fill in missing days with 0
    const data = [];
    const now = new Date();
    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(now);
      d.setDate(d.getDate() - i);
      const dateStr = d.toISOString().split('T')[0];
      const dayData = result.rows.find(r => r.date && r.date.toISOString().split('T')[0] === dateStr);
      data.push({
        date: d.toLocaleDateString('en', { weekday: 'short' }),
        value: dayData ? Math.round(dayData.total_cents) / 100 : 0,
      });
    }

    res.json({ chart: data });
  } catch (e) {
    // Return empty chart if credit_transactions table doesn't exist
    const data = [];
    const now = new Date();
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now); d.setDate(d.getDate() - i);
      data.push({ date: d.toLocaleDateString('en', { weekday: 'short' }), value: 0 });
    }
    res.json({ chart: data });
  }
});
