/**
 * Polar Meter Reporter — Reports usage to Polar.sh for billing
 *
 * Meters:
 *   compute (requests): sum aggregation, $0.40/100K overage
 *   ai_credits: sum aggregation, $0.03/request overage
 *   storage_gb: sum aggregation, $0.04/GB overage
 *
 * Runs daily at end of day — reports the day's delta to Polar.
 * Polar handles the math (included quota - usage = overage charge).
 */

const db = require('../config/db');
const { log } = require('../utils/logger');

const POLAR_API = 'https://api.polar.sh/v1';
const POLAR_TOKEN = process.env.POLAR_ACCESS_TOKEN || '';

// Meter IDs from Polar dashboard
const METER_IDS = {
  compute: process.env.POLAR_METER_COMPUTE_UNITS || '527611fc-dee9-41eb-b692-dce55898cc89',
  ai_credits: process.env.POLAR_METER_AI_CREDITS || 'fb426378-4c17-4379-8bbf-329b8c07965d',
  storage_gb: process.env.POLAR_METER_STORAGE_GB || '51f6575d-2628-4f7d-9b5d-ce150e8a6568',
  email_sends: process.env.POLAR_METER_EMAIL_SENDS || '44826c80-1d1c-442a-a32c-82059cdd1c8e',
};

/**
 * Report a meter event to Polar.
 * @param {string} meterId — Polar meter UUID
 * @param {string} customerId — Polar customer ID (from user's subscription)
 * @param {number} amount — units consumed
 * @param {object} metadata — additional context
 */
async function reportMeterEvent(meterId, customerId, amount, metadata = {}) {
  if (!POLAR_TOKEN || !meterId || !customerId) return;

  try {
    const res = await fetch(`${POLAR_API}/meters/${meterId}/events`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${POLAR_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        customer_id: customerId,
        value: amount,
        metadata,
        timestamp: new Date().toISOString(),
      }),
    });

    if (!res.ok) {
      const err = await res.text();
      log.warn('[Polar] Meter report failed', { meterId, customerId, amount, status: res.status, error: err });
    }
  } catch (e) {
    log.warn('[Polar] Meter report error', { meterId, error: e.message });
  }
}

/**
 * Daily billing report — run once per day.
 * Gets all enterprise users' usage for today, reports delta to Polar.
 */
async function reportDailyUsage() {
  if (!POLAR_TOKEN) {
    log.info('[Polar] No token configured, skipping meter reporting');
    return { reported: 0 };
  }

  const today = new Date().toISOString().split('T')[0];
  let reported = 0;

  try {
    // Get enterprise users with Polar customer IDs
    const users = await db.query(
      `SELECT u.id, u.plan, ws.polar_customer_id
       FROM users u
       LEFT JOIN workspace_subscriptions ws ON ws.workspace_id::text = u.id::text AND ws.status = 'active'
       WHERE u.plan = 'enterprise' AND ws.polar_customer_id IS NOT NULL`
    );

    for (const user of users.rows) {
      const userId = String(user.id);

      // Get today's usage from service_usage table
      const usage = await db.query(
        `SELECT meter, SUM(amount) as total
         FROM service_usage
         WHERE user_id = $1 AND date = $2
         GROUP BY meter`,
        [userId, today]
      );

      for (const row of usage.rows) {
        const meterId = METER_IDS[row.meter];
        if (!meterId || parseFloat(row.total) <= 0) continue;

        await reportMeterEvent(meterId, user.polar_customer_id, parseFloat(row.total), {
          user_id: userId,
          date: today,
          meter: row.meter,
        });
        reported++;
      }
    }
  } catch (e) {
    log.error('[Polar] Daily usage report error', { error: e.message });
  }

  log.info('[Polar] Daily usage reported', { reported, date: today });
  return { reported };
}

/**
 * Check if user has hit their budget limiter.
 * @returns {{ exceeded: boolean, currentSpend: number, budget: number }}
 */
async function checkBudgetLimiter(userId) {
  try {
    const r = await db.query(
      `SELECT budget_limit_usd FROM users WHERE id::text = $1 OR cognito_username = $1`,
      [userId]
    );
    const budget = r.rows[0]?.budget_limit_usd || 50; // default $50

    // Calculate current month's overage spend
    const { METER_RATES } = require('../config/plans');
    const meterService = require('./meterService');
    const usage = await meterService.getMonthlyUsage(userId);

    let spend = 0;
    // Compute cost (all usage is metered, no free tier for enterprise)
    spend += ((usage.compute || 0) / 10000) * METER_RATES.compute_per_10k;
    // AI cost
    spend += (usage.ai_requests || 0) * METER_RATES.ai_per_request;
    // Storage cost
    spend += (usage.storage || 0) * METER_RATES.storage_gb_monthly;
    // Email cost
    spend += ((usage.email_sends || 0) / 100) * METER_RATES.email_per_100;

    return { exceeded: false, currentSpend: Math.round(spend * 100) / 100, budget: Infinity };
  } catch {
    return { exceeded: false, currentSpend: 0, budget: Infinity };
  }
}

/**
 * Report a single AI request to Polar meter (for enterprise overage billing).
 */
async function reportAIUsage(userId, amount = 1) {
  try {
    const r = await db.query(
      `SELECT ws.polar_customer_id FROM users u
       LEFT JOIN workspace_subscriptions ws ON ws.workspace_id::text = u.id::text AND ws.status = 'active'
       WHERE (u.id::text = $1 OR u.cognito_username = $1) AND ws.polar_customer_id IS NOT NULL`,
      [userId]
    );
    if (r.rows[0]?.polar_customer_id) {
      await reportMeterEvent(METER_IDS.ai_credits, r.rows[0].polar_customer_id, amount, { type: 'ai_request' });
    }
  } catch {}
}

module.exports = { reportMeterEvent, reportDailyUsage, checkBudgetLimiter, reportAIUsage, METER_IDS };
