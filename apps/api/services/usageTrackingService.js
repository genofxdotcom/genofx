/**
 * Usage Tracking Service — replaces DynamoDB quotaService
 * Tracks per-workspace resource usage in RDS, flushes to Polar hourly.
 */

const { query } = require('../config/db');
const { PLAN_LIMITS } = require('../config/plans');
const { log } = require('../utils/logger');

function todayDate() {
  return new Date().toISOString().slice(0, 10);
}

async function ensureUsageRow(workspaceId) {
  const period = todayDate();
  await query(
    `INSERT INTO workspace_usage (workspace_id, period_start)
     VALUES ($1, $2) ON CONFLICT (workspace_id, period_start) DO NOTHING`,
    [workspaceId, period]
  );
  return period;
}

exports.getUsage = async (workspaceId) => {
  const period = todayDate().slice(0, 7);
  const result = await query(
    `SELECT
       COALESCE(SUM(actions_count), 0)      AS actions_count,
       COALESCE(SUM(storage_bytes), 0)      AS storage_bytes,
       COALESCE(SUM(bandwidth_bytes), 0)    AS bandwidth_bytes,
       COALESCE(SUM(api_calls_count), 0)    AS api_calls_count,
       COALESCE(SUM(ai_messages_count), 0)  AS ai_messages_count
     FROM workspace_usage
     WHERE workspace_id = $1 AND to_char(period_start, 'YYYY-MM') = $2`,
    [workspaceId, period]
  );
  return result.rows[0];
};

exports.getPlanLimits = async (workspaceId) => {
  const ws = await query('SELECT plan FROM workspaces WHERE id = $1', [workspaceId]);
  const plan = ws.rows[0]?.plan || 'free';
  return { plan, limits: PLAN_LIMITS[plan] || PLAN_LIMITS.free };
};

exports.checkQuota = async (workspaceId, category, amount = 1) => {
  const [usage, { plan, limits }] = await Promise.all([
    exports.getUsage(workspaceId),
    exports.getPlanLimits(workspaceId),
  ]);
  const fieldMap = {
    actions:   ['actions_count',   'actions'],
    storage:   ['storage_bytes',   'storage_bytes'],
    database:  ['db_rows_count',   'db_rows'],
    bandwidth: ['bandwidth_bytes', 'bandwidth_bytes'],
    api:       ['api_calls_count', 'api_calls'],
  };
  const [usageField, limitField] = fieldMap[category] || [];
  if (!usageField) throw new Error(`Unknown quota category: ${category}`);
  const used = parseInt(usage[usageField] || 0, 10);
  const limit = limits[limitField];
  if (limit !== Infinity && used + amount > limit) {
    const err = new Error(`Quota exceeded for ${category}. Used: ${used}/${limit}`);
    err.code = 'QUOTA_EXCEEDED';
    err.category = category;
    err.used = used;
    err.limit = limit;
    err.plan = plan;
    throw err;
  }
  return true;
};

exports.trackUsage = async (workspaceId, category, amount = 1) => {
  if (!workspaceId || amount === 0) return;
  const columnMap = {
    actions:   'actions_count',
    storage:   'storage_bytes',
    database:  'db_rows_count',
    bandwidth: 'bandwidth_bytes',
    api:       'api_calls_count',
  };
  const column = columnMap[category];
  if (!column) return;
  try {
    const period = await ensureUsageRow(workspaceId);
    await query(
      `UPDATE workspace_usage
       SET ${column} = GREATEST(0, ${column} + $1), updated_at = NOW()
       WHERE workspace_id = $2 AND period_start = $3`,
      [amount, workspaceId, period]
    );
  } catch (err) {
    log.warn('[usageTracking] Failed to track', { workspaceId, category, error: err.message });
  }
};

exports.getUsageWithLimits = async (workspaceId) => {
  const [usage, { plan, limits }] = await Promise.all([
    exports.getUsage(workspaceId),
    exports.getPlanLimits(workspaceId),
  ]);
  return {
    plan,
    actions:     { used: parseInt(usage.actions_count, 10),   limit: limits.actions },
    storage:     { used: parseInt(usage.storage_bytes, 10),   limit: limits.storage_bytes },
    bandwidth:   { used: parseInt(usage.bandwidth_bytes, 10), limit: limits.bandwidth_bytes },
    api:         { used: parseInt(usage.api_calls_count, 10), limit: limits.api_calls },
    ai_messages: { used: parseInt(usage.ai_messages_count || 0, 10), limit: limits.ai_messages },
  };
};

// Flush to Polar meters — called by hourly cron
exports.flushToPolar = async () => {
  if (!process.env.POLAR_ACCESS_TOKEN) return;
  try {
    const { Polar } = require('@polar-sh/sdk');
    const polar = new Polar({ accessToken: process.env.POLAR_ACCESS_TOKEN });
    const rows = await query(
      `SELECT wu.*, w.polar_customer_id
       FROM workspace_usage wu
       JOIN workspaces w ON wu.workspace_id = w.id
       WHERE w.polar_customer_id IS NOT NULL
         AND (wu.last_flushed_to_polar IS NULL OR wu.updated_at > wu.last_flushed_to_polar)
       LIMIT 100`
    );
    for (const row of rows.rows) {
      if (!row.polar_customer_id) continue;
      try {
        await polar.meters.ingestEvents({
          events: [
            { customerId: row.polar_customer_id, name: 'actions',    value: row.actions_count,   timestamp: new Date().toISOString() },
            { customerId: row.polar_customer_id, name: 'storage_gb', value: Math.ceil(row.storage_bytes / (1024 ** 3)), timestamp: new Date().toISOString() },
            { customerId: row.polar_customer_id, name: 'db_rows_k',  value: Math.ceil(row.db_rows_count / 1000), timestamp: new Date().toISOString() },
            { customerId: row.polar_customer_id, name: 'bandwidth_gb', value: Math.ceil(row.bandwidth_bytes / (1024 ** 3)), timestamp: new Date().toISOString() },
            { customerId: row.polar_customer_id, name: 'api_calls',  value: row.api_calls_count, timestamp: new Date().toISOString() },
          ]
        });
        await query(
          'UPDATE workspace_usage SET last_flushed_to_polar = NOW() WHERE id = $1',
          [row.id]
        );
      } catch (e) {
        log.warn('[usageTracking] Polar flush failed for workspace', { workspaceId: row.workspace_id, error: e.message });
      }
    }
  } catch (e) {
    log.error('[usageTracking] flushToPolar error', { error: e.message });
  }
};
