/**
 * Meter Service — Shared usage tracking for all GenofX Services
 * 
 * Tracks 3 meters across 5 services:
 *   compute  — function invocations, run executions, build minutes, job steps
 *   storage  — pages files, function code, build artifacts, drive files
 *   bandwidth — pages egress, function responses (currently free via R2/CF)
 * 
 * Usage is aggregated daily per user per service per meter.
 * Monthly totals determine if user is within plan limits or in overage.
 */

const db = require('../config/db');
const { log } = require('../utils/logger');

// ─── Record Usage ────────────────────────────────────────────────────────────

/**
 * Record usage for a service meter. Upserts into service_usage (daily aggregate).
 * @param {string} userId
 * @param {string} service - 'functions'|'run'|'build'|'jobs'|'pages'
 * @param {string} meter - 'compute'|'storage'|'bandwidth'
 * @param {number} amount - units to add (requests, MB, minutes, etc.)
 */
async function record(userId, service, meter, amount) {
  if (!userId || !service || !meter || !amount) return;
  try {
    await db.query(
      `INSERT INTO service_usage (user_id, service, meter, amount, date)
       VALUES ($1, $2, $3, $4, CURRENT_DATE)
       ON CONFLICT (user_id, service, meter, date)
       DO UPDATE SET amount = service_usage.amount + EXCLUDED.amount`,
      [userId, service, meter, amount]
    );
  } catch (e) {
    log.warn('[Meter] Failed to record', { userId, service, meter, amount, error: e.message });
  }
}

// ─── Query Usage ─────────────────────────────────────────────────────────────

/**
 * Get monthly usage totals for a user across all services.
 * @returns {{ compute: number, storage: number, bandwidth: number }}
 */
async function getMonthlyUsage(userId) {
  try {
    const r = await db.query(
      `SELECT meter, SUM(amount) as total
       FROM service_usage
       WHERE user_id = $1 AND date >= date_trunc('month', CURRENT_DATE)
       GROUP BY meter`,
      [userId]
    );
    const usage = { compute: 0, storage: 0, bandwidth: 0 };
    for (const row of r.rows) {
      usage[row.meter] = parseFloat(row.total) || 0;
    }
    return usage;
  } catch (e) {
    log.warn('[Meter] Failed to get monthly usage', { userId, error: e.message });
    return { compute: 0, storage: 0, bandwidth: 0 };
  }
}

/**
 * Get usage breakdown by service for a user this month.
 * @returns {Array<{service, meter, total}>}
 */
async function getUsageBreakdown(userId) {
  try {
    const r = await db.query(
      `SELECT service, meter, SUM(amount) as total
       FROM service_usage
       WHERE user_id = $1 AND date >= date_trunc('month', CURRENT_DATE)
       GROUP BY service, meter
       ORDER BY service, meter`,
      [userId]
    );
    return r.rows;
  } catch (e) {
    return [];
  }
}

/**
 * Get daily usage for charts (last 30 days).
 */
async function getDailyUsage(userId, days = 30) {
  try {
    const r = await db.query(
      `SELECT date, meter, SUM(amount) as total
       FROM service_usage
       WHERE user_id = $1 AND date >= CURRENT_DATE - $2::int
       GROUP BY date, meter
       ORDER BY date`,
      [userId, days]
    );
    return r.rows;
  } catch (e) {
    return [];
  }
}

// ─── Plan Checks ─────────────────────────────────────────────────────────────

/**
 * Check if user can perform an action based on their plan and current usage.
 * @param {string} userId
 * @param {string} meter - which meter to check
 * @param {number} amount - amount about to be consumed
 * @returns {{ allowed: boolean, remaining: number, used: number, limit: number, overage: boolean }}
 */
async function checkLimit(userId, meter, amount = 1) {
  const { PLAN_LIMITS } = require('../config/plans');

  // Get user plan
  let plan = 'free';
  try {
    const r = await db.query(
      `SELECT plan FROM users WHERE id::text = $1 OR cognito_username = $1`, [userId]
    );
    plan = r.rows[0]?.plan || 'free';
  } catch {}

  const limits = PLAN_LIMITS[plan] || PLAN_LIMITS.free;
  const usage = await getMonthlyUsage(userId);

  // Route meter check to correct plan limit
  let used, limit;
  if (meter === 'compute') {
    used = usage.compute || 0;
    limit = limits.compute_monthly || 0;
  } else if (meter === 'build_minutes') {
    used = usage.build_minutes || 0;
    limit = limits.build_minutes_monthly || 0;
  } else if (meter === 'storage') {
    used = usage.storage || 0;
    limit = limits.storage_gb || 0;
  } else {
    used = 0;
    limit = 0;
  }
  const remaining = Math.max(0, limit - used);

  // Free plan past its allowance: NOT a blanket hard stop. Credits decide (same rule as services/entitlements.js):
  // with a balance the call is allowed and the CALLER bills the overage via creditService.meterAndCharge;
  // with none it is blocked and the reason says so. (Was: blocked even for accounts holding $99 of credits.)
  if (plan === 'free' && used + amount > limit) {
    const balance = await require('./entitlements').getBalanceCents(userId);
    if (balance >= 1) return { allowed: true, remaining, used, limit, overage: true, metered: true, plan, balance_cents: balance };
    return { allowed: false, reason: 'free_limit_no_credits', remaining, used, limit, overage: false, plan, balance_cents: balance };
  }

  // Enterprise: always allowed (overage billing)
  return {
    allowed: true,
    remaining,
    used,
    limit,
    overage: used + amount > limit,
    plan,
  };
}

module.exports = { record, getMonthlyUsage, getUsageBreakdown, getDailyUsage, checkLimit };
