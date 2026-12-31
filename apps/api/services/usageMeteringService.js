/**
 * Usage Metering Service
 * 
 * Tracks compute minutes per user per day.
 * Free tier: 45 min/day baseline, up to 270 min/day with ads.
 * Paid tiers: 30h/month (1800 min/month).
 * 
 * Called by the session service on session start/stop to record duration.
 */
const db = require('../config/db');

/**
 * Record compute time for a session that just ended.
 */
async function recordSessionDuration({ userId, cosmoId, durationSeconds }) {
  const durationMinutes = Math.ceil(durationSeconds / 60);
  const today = new Date().toISOString().slice(0, 10); // YYYY-MM-DD

  await db.query(
    `INSERT INTO usage_daily (user_id, cosmo_id, date, compute_minutes)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (user_id, cosmo_id, date)
     DO UPDATE SET compute_minutes = usage_daily.compute_minutes + $4, updated_at = NOW()`,
    [userId, cosmoId, today, durationMinutes]
  );

  return { userId, cosmoId, date: today, addedMinutes: durationMinutes };
}

/**
 * Get today's usage for a user.
 */
async function getDailyUsage({ userId, cosmoId }) {
  const today = new Date().toISOString().slice(0, 10);
  const result = await db.query(
    `SELECT COALESCE(SUM(compute_minutes), 0) as total_minutes
     FROM usage_daily WHERE user_id = $1 AND date = $2`,
    [userId, today]
  );
  return { minutes: parseInt(result.rows[0]?.total_minutes || 0) };
}

/**
 * Get monthly usage for a user (for billing/overage calculation).
 */
async function getMonthlyUsage({ userId }) {
  const startOfMonth = new Date();
  startOfMonth.setDate(1);
  startOfMonth.setHours(0, 0, 0, 0);

  const result = await db.query(
    `SELECT COALESCE(SUM(compute_minutes), 0) as total_minutes
     FROM usage_daily WHERE user_id = $1 AND date >= $2`,
    [userId, startOfMonth.toISOString().slice(0, 10)]
  );
  return { minutes: parseInt(result.rows[0]?.total_minutes || 0) };
}

/**
 * Check if user has exceeded daily free limit.
 * Free tier: 45 min baseline, 270 min max with ads.
 */
async function canStartSession({ userId, tier }) {
  if (tier !== 'free') return { allowed: true, reason: null };

  const { minutes } = await getDailyUsage({ userId });
  const MAX_FREE_DAILY = 270; // 4.5h with ads

  if (minutes >= MAX_FREE_DAILY) {
    return { allowed: false, reason: 'Daily compute limit reached. Upgrade to a paid tier for more time.' };
  }

  return { allowed: true, remainingMinutes: MAX_FREE_DAILY - minutes };
}

module.exports = { recordSessionDuration, getDailyUsage, getMonthlyUsage, canStartSession };
