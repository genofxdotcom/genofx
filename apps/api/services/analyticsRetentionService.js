/**
 * Analytics Retention Service — data funnel maintenance
 *
 * Existing tables:
 *   analytics_events — raw events (page_view, app_launch, file_upload, etc.)
 *   analytics_daily  — aggregated daily metrics
 *   service_usage    — per-service meter tracking (already exists)
 *
 * Retention policy:
 *   - Raw events (analytics_events): keep 30 days, then delete
 *   - Daily aggregates (analytics_daily): keep 1 year, then archive/delete
 *   - Service usage (service_usage): keep 6 months, summarize older into monthly
 *
 * Summarization:
 *   Before deleting raw events, aggregate them into analytics_daily:
 *     - page_views per day
 *     - unique_users per day
 *     - function_invocations per day
 *     - builds_triggered per day
 *     - pages_deployed per day
 *     - signups per day
 *
 * Cron: Runs daily at 3 AM UTC (server.js)
 */

const db = require('../config/db');
const { log } = require('../utils/logger');

/**
 * Main retention job — call daily.
 */
async function runRetention() {
  const results = { summarized: 0, eventsDeleted: 0, dailyDeleted: 0, usageSummarized: 0 };

  try {
    // 1. Summarize yesterday's events into analytics_daily (if not already done)
    results.summarized = await summarizeYesterday();

    // 2. Delete raw events older than 30 days
    results.eventsDeleted = await deleteOldEvents(30);

    // 3. Delete daily aggregates older than 1 year
    results.dailyDeleted = await deleteOldDaily(365);

    // 4. Summarize old service_usage into monthly (older than 6 months)
    results.usageSummarized = await summarizeOldUsage(180);

    log.info('[Retention] Complete', results);
  } catch (e) {
    log.error('[Retention] Error', { error: e.message });
  }

  return results;
}

/**
 * Summarize yesterday's raw events into analytics_daily.
 */
async function summarizeYesterday() {
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  const dateStr = yesterday.toISOString().split('T')[0];

  // Check if already summarized
  const existing = await db.query(`SELECT id FROM analytics_daily WHERE date=$1 LIMIT 1`, [dateStr]);
  if (existing.rows.length > 0) return 0;

  // Aggregate events by type
  const metrics = await db.query(
    `SELECT event, COUNT(*) as cnt, COUNT(DISTINCT user_id) as uniq_users
     FROM analytics_events
     WHERE created_at >= $1::date AND created_at < ($1::date + INTERVAL '1 day')
     GROUP BY event`,
    [dateStr]
  );

  let inserted = 0;
  for (const row of metrics.rows) {
    await db.query(
      `INSERT INTO analytics_daily (date, metric, value, metadata)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (date, metric) DO UPDATE SET value = EXCLUDED.value, metadata = EXCLUDED.metadata`,
      [dateStr, row.event, row.cnt, JSON.stringify({ unique_users: parseInt(row.uniq_users) })]
    );
    inserted++;
  }

  // Also summarize total unique users for the day
  const totalUsers = await db.query(
    `SELECT COUNT(DISTINCT user_id) as cnt FROM analytics_events
     WHERE created_at >= $1::date AND created_at < ($1::date + INTERVAL '1 day') AND user_id IS NOT NULL`,
    [dateStr]
  );
  if (totalUsers.rows[0]?.cnt > 0) {
    await db.query(
      `INSERT INTO analytics_daily (date, metric, value) VALUES ($1, 'unique_users', $2)
       ON CONFLICT (date, metric) DO UPDATE SET value = EXCLUDED.value`,
      [dateStr, totalUsers.rows[0].cnt]
    );
    inserted++;
  }

  return inserted;
}

/**
 * Delete raw events older than N days.
 */
async function deleteOldEvents(days) {
  const r = await db.query(
    `DELETE FROM analytics_events WHERE created_at < NOW() - ($1 || ' days')::interval RETURNING id`,
    [days]
  );
  return r.rowCount || 0;
}

/**
 * Delete daily aggregates older than N days.
 */
async function deleteOldDaily(days) {
  const r = await db.query(
    `DELETE FROM analytics_daily WHERE date < CURRENT_DATE - $1 RETURNING id`,
    [days]
  );
  return r.rowCount || 0;
}

/**
 * Summarize old service_usage into monthly totals and delete daily records.
 */
async function summarizeOldUsage(days) {
  // Get months that are fully in the past and older than retention
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - days);
  const cutoffMonth = `${cutoff.getFullYear()}-${String(cutoff.getMonth() + 1).padStart(2, '0')}-01`;

  // Aggregate old daily usage into monthly (store in analytics_daily as "usage_monthly_*")
  const r = await db.query(
    `SELECT user_id, service, meter, date_trunc('month', date) as month, SUM(amount) as total
     FROM service_usage
     WHERE date < $1
     GROUP BY user_id, service, meter, date_trunc('month', date)`,
    [cutoffMonth]
  );

  for (const row of r.rows) {
    const metric = `usage_${row.service}_${row.meter}_monthly`;
    const monthStr = new Date(row.month).toISOString().split('T')[0];
    await db.query(
      `INSERT INTO analytics_daily (date, metric, value, metadata)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (date, metric) DO UPDATE SET value = EXCLUDED.value`,
      [monthStr, metric, row.total, JSON.stringify({ user_id: row.user_id, service: row.service })]
    );
  }

  // Delete old daily records
  if (r.rows.length > 0) {
    await db.query(`DELETE FROM service_usage WHERE date < $1`, [cutoffMonth]);
  }

  return r.rows.length;
}

module.exports = { runRetention, summarizeYesterday, deleteOldEvents, deleteOldDaily };
