/**
 * Compute Usage Service - Workspace-scoped compute time tracking
 * 
 * Tracks compute usage per workspace, enforces daily limits for free plan,
 * calculates Compute Units (CU), and reports overusage to Polar.sh.
 * 
 * Key formulas:
 * - CU = hours × (RAM_GB / 4)
 * - Free plan daily limit: 7200 seconds (2 hours)
 * - RAM tiers: 4, 8, 16, 32 GB (all with 4 vCPU max)
 * - Storage overusage: (storage_GB - 5) × $0.05/month
 * - Compute overusage: CU × $0.10
 */

const db = require('../config/db');
const { log } = require('../utils/logger');

// ─── Constants ───────────────────────────────────────────────────────────────

// Free plan: no app launching. Enterprise: 120 units/month included.
// 1 compute unit = 1 hr at 1GB/0.5vCPU (reference tier)
const FREE_DAILY_LIMIT_SECONDS = 0;           // Free users cannot launch apps
const ENTERPRISE_MONTHLY_UNITS = 120;          // 120 compute units/month included
const VALID_RAM_TIERS = ['512', '1024', '2048', '4096', '8192'];  // MB values matching Fargate combos
const RAM_TIER_MB = { '512': 512, '1024': 1024, '2048': 2048, '4096': 4096, '8192': 8192 };
const COMPUTE_RATE_PER_UNIT = 0.07;           // $0.07 per compute unit overage
const STORAGE_RATE_PER_GB = 0.04;             // $0.04/GB/month overage
const STORAGE_INCLUDED_GB = 10;               // 10 GB included in Enterprise
// Resource multipliers: 1 unit = 1 hr at 1GB/0.5vCPU
const RESOURCE_MULTIPLIERS = { 512: 0.5, 1024: 1, 2048: 2, 4096: 4, 8192: 8 };

// ─── Helper Functions ────────────────────────────────────────────────────────

/**
 * Parse RAM tier (MB string or number) to resource multiplier
 * @param {string|number} ramMb - e.g. 512, 1024, 2048, 4096, 8192
 * @returns {number} Resource multiplier (1 = reference tier 1GB/0.5vCPU)
 */
function getResourceMultiplier(ramMb) {
  const mb = parseInt(ramMb, 10);
  return RESOURCE_MULTIPLIERS[mb] || 1;
}

/**
 * Calculate Compute Units from hours and RAM MB
 * 1 unit = 1 hr at 1GB/0.5vCPU (reference). Higher RAM tiers consume more.
 * @param {number} hours - Compute hours
 * @param {number} ramMb - RAM in MB (512, 1024, 2048, 4096, 8192)
 * @returns {number} Compute Units consumed
 */
function calculateCU(hours, ramMb) {
  const multiplier = getResourceMultiplier(ramMb);
  return hours * multiplier;
}

// Legacy alias kept for backward compatibility
function parseRamTierGB(ramTier) {
  // Old format: '4gb' → 4, new format: 1024 → 1
  if (typeof ramTier === 'string' && ramTier.endsWith('gb')) {
    return parseInt(ramTier, 10);
  }
  return (parseInt(ramTier, 10) || 1024) / 1024;
}

/**
 * Get today's date as YYYY-MM-DD string in UTC
 * @returns {string}
 */
function getTodayUTC() {
  return new Date().toISOString().split('T')[0];
}

// ─── Core Functions ──────────────────────────────────────────────────────────

/**
 * Track session compute time for a workspace.
 * Records compute seconds and CU in workspace_usage_daily table.
 * 
 * @param {number} workspaceId - Workspace ID
 * @param {string} sessionId - Session identifier
 * @param {Date|string} startTime - Session start time
 * @param {Date|string} endTime - Session end time
 * @param {string} ramTier - RAM tier ('4gb', '8gb', '16gb', '32gb')
 * @returns {Object} { compute_seconds, compute_cu, date }
 */
async function trackSessionTime(workspaceId, sessionId, startTime, endTime, ramTier = '4gb') {
  if (!workspaceId) throw new Error('workspaceId is required');
  if (!sessionId) throw new Error('sessionId is required');
  if (!startTime || !endTime) throw new Error('startTime and endTime are required');

  const start = new Date(startTime);
  const end = new Date(endTime);

  if (isNaN(start.getTime()) || isNaN(end.getTime())) {
    throw new Error('Invalid startTime or endTime');
  }

  if (end <= start) {
    throw new Error('endTime must be after startTime');
  }

  // Validate RAM tier (accept MB values)
  const ramMb = parseInt(ramTier, 10) || 1024;

  // Calculate duration in seconds
  const durationSeconds = Math.floor((end - start) / 1000);

  // Calculate CU using resource multiplier
  const hours = durationSeconds / 3600;
  const cu = calculateCU(hours, ramMb);

  // Determine the date for this usage record (based on start time, UTC)
  const usageDate = start.toISOString().split('T')[0];

  try {
    // Upsert into workspace_usage_daily
    const result = await db.query(
      `INSERT INTO workspace_usage_daily (workspace_id, date, compute_seconds, compute_cu, session_count, ram_tier)
       VALUES ($1, $2, $3, $4, 1, $5)
       ON CONFLICT (workspace_id, date)
       DO UPDATE SET
         compute_seconds = workspace_usage_daily.compute_seconds + EXCLUDED.compute_seconds,
         compute_cu = workspace_usage_daily.compute_cu + EXCLUDED.compute_cu,
         session_count = workspace_usage_daily.session_count + 1,
         ram_tier = EXCLUDED.ram_tier,
         updated_at = NOW()
       RETURNING *`,
      [workspaceId, usageDate, durationSeconds, cu, String(ramMb)]
    );

    log.info('[ComputeUsage] Session time tracked', {
      workspaceId, sessionId, durationSeconds,
      computeUnits: cu, ramMb, date: usageDate
    });

    return {
      compute_seconds: durationSeconds,
      compute_cu: parseFloat(cu.toFixed(4)),
      date: usageDate
    };
  } catch (error) {
    log.error('[ComputeUsage] Failed to track session time', {
      workspaceId, sessionId, error: error.message
    });
    throw error;
  }
}

/**
 * Get daily usage for a workspace on a specific date.
 * 
 * @param {number} workspaceId - Workspace ID
 * @param {string|Date} date - Date to query (YYYY-MM-DD or Date object)
 * @returns {Object} { compute_seconds, compute_cu, session_count, storage_bytes, ram_tier }
 */
async function getDailyUsage(workspaceId, date) {
  if (!workspaceId) throw new Error('workspaceId is required');

  const queryDate = date instanceof Date ? date.toISOString().split('T')[0] : (date || getTodayUTC());

  try {
    const result = await db.query(
      `SELECT compute_seconds, compute_cu, session_count, storage_bytes, ram_tier
       FROM workspace_usage_daily
       WHERE workspace_id = $1 AND date = $2`,
      [workspaceId, queryDate]
    );

    if (result.rows.length === 0) {
      // No usage recorded for this date - return defaults
      return {
        compute_seconds: 0,
        compute_cu: 0,
        session_count: 0,
        storage_bytes: 0,
        ram_tier: '4gb'
      };
    }

    const row = result.rows[0];
    return {
      compute_seconds: row.compute_seconds || 0,
      compute_cu: parseFloat(row.compute_cu) || 0,
      session_count: row.session_count || 0,
      storage_bytes: parseInt(row.storage_bytes) || 0,
      ram_tier: row.ram_tier || '4gb'
    };
  } catch (error) {
    log.error('[ComputeUsage] Failed to get daily usage', {
      workspaceId, date: queryDate, error: error.message
    });
    throw error;
  }
}

/**
 * Check if a workspace is allowed to start/continue a session based on daily limits.
 * Free plan: 2h/day hard limit. Enterprise: unlimited (tracked for billing).
 * 
 * @param {number} workspaceId - Workspace ID
 * @returns {Object} { allowed, remaining (seconds), used (seconds), limit (seconds), tier }
 */
async function checkDailyLimit(workspaceId) {
  if (!workspaceId) throw new Error('workspaceId is required');

  try {
    // Get workspace plan/tier
    const wsResult = await db.query(
      `SELECT w.plan, w.ram_tier, ws.tier as subscription_tier
       FROM workspaces w
       LEFT JOIN workspace_subscriptions ws ON ws.workspace_id = w.id AND ws.status = 'active'
       WHERE w.id = $1`,
      [workspaceId]
    );

    if (wsResult.rows.length === 0) {
      throw new Error(`Workspace ${workspaceId} not found`);
    }

    const workspace = wsResult.rows[0];
    const tier = workspace.subscription_tier || workspace.plan || 'free';
    const isEnterprise = tier === 'enterprise';

    // Free plan: app launching disabled entirely
    if (!isEnterprise) {
      return {
        allowed: false,
        remaining: 0,
        used: 0,
        limit: 0,
        tier: 'free',
        reason: 'App launching requires Enterprise plan',
      };
    }

    // Enterprise: check monthly compute unit quota
    const now = new Date();
    const monthStart = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
    const monthUsageResult = await db.query(
      `SELECT COALESCE(SUM(compute_cu), 0) as total_units
       FROM workspace_usage_daily
       WHERE workspace_id = $1 AND date >= $2`,
      [workspaceId, monthStart]
    );
    const usedUnits = parseFloat(monthUsageResult.rows[0]?.total_units || 0);
    const remaining = Math.max(0, ENTERPRISE_MONTHLY_UNITS - usedUnits);

    return {
      allowed: true, // Enterprise can always launch (overage billing kicks in)
      remaining,
      used: usedUnits,
      limit: ENTERPRISE_MONTHLY_UNITS,
      tier: 'enterprise',
    };
  } catch (error) {
    log.error('[ComputeUsage] Failed to check daily limit', {
      workspaceId, error: error.message
    });
    throw error;
  }
}

/**
 * Cron job function: Calculate and store daily usage for all enterprise workspaces.
 * Reports overusage to Polar.sh via the polarService.
 * 
 * Should be called once daily (e.g., at 23:59 UTC).
 * 
 * @returns {Object} { processed, reported, errors }
 */
async function reportDailyUsage() {
  const today = getTodayUTC();
  let processed = 0;
  let reported = 0;
  let errors = 0;

  log.info('[ComputeUsage] Starting daily usage report', { date: today });

  try {
    // Get all enterprise workspaces with active subscriptions
    const wsResult = await db.query(
      `SELECT w.id as workspace_id, w.storage_used_bytes, w.ram_tier,
              ws.polar_customer_id, ws.polar_subscription_id
       FROM workspaces w
       INNER JOIN workspace_subscriptions ws ON ws.workspace_id = w.id
       WHERE ws.status = 'active' AND ws.tier = 'enterprise'`
    );

    const workspaces = wsResult.rows;
    log.info('[ComputeUsage] Found enterprise workspaces to process', { count: workspaces.length });

    for (const workspace of workspaces) {
      try {
        // Get or create today's usage record
        const usage = await getDailyUsage(workspace.workspace_id, today);

        // Calculate storage in GB
        const storageBytes = workspace.storage_used_bytes || 0;
        const storageGB = storageBytes / (1024 * 1024 * 1024);

        // Update storage_bytes in the daily record
        await db.query(
          `INSERT INTO workspace_usage_daily (workspace_id, date, compute_seconds, compute_cu, storage_bytes, session_count, ram_tier)
           VALUES ($1, $2, $3, $4, $5, $6, $7)
           ON CONFLICT (workspace_id, date)
           DO UPDATE SET
             storage_bytes = EXCLUDED.storage_bytes,
             updated_at = NOW()`,
          [
            workspace.workspace_id,
            today,
            usage.compute_seconds,
            usage.compute_cu,
            storageBytes,
            usage.session_count,
            workspace.ram_tier || '4gb'
          ]
        );

        processed++;

        // Check for overusage and report to Polar.sh
        const computeCU = usage.compute_cu;
        const storageOverageGB = Math.max(0, storageGB - STORAGE_INCLUDED_GB);
        const hasOverusage = computeCU > 0 || storageOverageGB > 0;

        if (hasOverusage && workspace.polar_customer_id) {
          try {
            // Lazy-load polarService to avoid circular dependencies
            const polarService = require('./polarService');

            if (computeCU > 0 && typeof polarService.reportUsage === 'function') {
              await polarService.reportUsage(workspace.workspace_id, {
                type: 'compute',
                units: computeCU,
                metadata: {
                  date: today,
                  ramTier: workspace.ram_tier,
                  seconds: usage.compute_seconds
                }
              });
            }

            if (storageOverageGB > 0 && typeof polarService.reportUsage === 'function') {
              await polarService.reportUsage(workspace.workspace_id, {
                type: 'storage',
                units: storageOverageGB,
                metadata: {
                  date: today,
                  totalGB: storageGB,
                  overageGB: storageOverageGB
                }
              });
            }

            reported++;
            log.info('[ComputeUsage] Reported overusage to Polar.sh', {
              workspaceId: workspace.workspace_id,
              computeCU,
              storageOverageGB
            });
          } catch (polarError) {
            log.warn('[ComputeUsage] Failed to report to Polar.sh (non-fatal)', {
              workspaceId: workspace.workspace_id,
              error: polarError.message
            });
            errors++;
          }
        }
      } catch (wsError) {
        log.error('[ComputeUsage] Failed to process workspace', {
          workspaceId: workspace.workspace_id,
          error: wsError.message
        });
        errors++;
      }
    }

    log.info('[ComputeUsage] Daily usage report complete', {
      date: today,
      processed,
      reported,
      errors
    });

    return { processed, reported, errors };
  } catch (error) {
    log.error('[ComputeUsage] Daily usage report failed', { error: error.message });
    throw error;
  }
}

/**
 * Get aggregated monthly usage for a workspace (for billing display).
 * 
 * @param {number} workspaceId - Workspace ID
 * @param {number} year - Year (e.g. 2026)
 * @param {number} month - Month (1-12)
 * @returns {Object} Monthly usage summary with cost breakdown
 */
async function getMonthlyUsage(workspaceId, year, month) {
  if (!workspaceId) throw new Error('workspaceId is required');
  if (!year || !month) throw new Error('year and month are required');

  // Build date range for the month
  const startDate = `${year}-${String(month).padStart(2, '0')}-01`;
  const endMonth = month === 12 ? 1 : month + 1;
  const endYear = month === 12 ? year + 1 : year;
  const endDate = `${endYear}-${String(endMonth).padStart(2, '0')}-01`;

  try {
    // Aggregate daily records for the month
    const result = await db.query(
      `SELECT
         COALESCE(SUM(compute_seconds), 0) as total_compute_seconds,
         COALESCE(SUM(compute_cu), 0) as total_compute_cu,
         COALESCE(SUM(session_count), 0) as total_sessions,
         COALESCE(MAX(storage_bytes), 0) as peak_storage_bytes,
         COUNT(*) as days_active
       FROM workspace_usage_daily
       WHERE workspace_id = $1 AND date >= $2 AND date < $3`,
      [workspaceId, startDate, endDate]
    );

    const row = result.rows[0];
    const totalComputeSeconds = parseInt(row.total_compute_seconds) || 0;
    const totalComputeCU = parseFloat(row.total_compute_cu) || 0;
    const totalSessions = parseInt(row.total_sessions) || 0;
    const peakStorageBytes = parseInt(row.peak_storage_bytes) || 0;
    const daysActive = parseInt(row.days_active) || 0;

    // Calculate costs
    const totalComputeHours = totalComputeSeconds / 3600;
    const peakStorageGB = peakStorageBytes / (1024 * 1024 * 1024);
    const storageOverageGB = Math.max(0, peakStorageGB - STORAGE_INCLUDED_GB);
    const computeCost = totalComputeCU * COMPUTE_RATE_PER_UNIT;
    const storageCost = storageOverageGB * STORAGE_RATE_PER_GB;
    const totalOverageCost = computeCost + storageCost;

    return {
      workspace_id: workspaceId,
      year,
      month,
      period: { start: startDate, end: endDate },
      compute: {
        total_seconds: totalComputeSeconds,
        total_hours: parseFloat(totalComputeHours.toFixed(2)),
        total_cu: parseFloat(totalComputeCU.toFixed(4)),
        cost: parseFloat(computeCost.toFixed(2))
      },
      storage: {
        peak_bytes: peakStorageBytes,
        peak_gb: parseFloat(peakStorageGB.toFixed(2)),
        overage_gb: parseFloat(storageOverageGB.toFixed(2)),
        cost: parseFloat(storageCost.toFixed(2))
      },
      sessions: {
        total: totalSessions,
        days_active: daysActive
      },
      cost: {
        compute_overage: parseFloat(computeCost.toFixed(2)),
        storage_overage: parseFloat(storageCost.toFixed(2)),
        total_overage: parseFloat(totalOverageCost.toFixed(2))
      }
    };
  } catch (error) {
    log.error('[ComputeUsage] Failed to get monthly usage', {
      workspaceId, year, month, error: error.message
    });
    throw error;
  }
}

// ─── Exports ─────────────────────────────────────────────────────────────────

module.exports = {
  trackSessionTime,
  getDailyUsage,
  checkDailyLimit,
  reportDailyUsage,
  getMonthlyUsage,
  // Constants (exported for testing)
  FREE_DAILY_LIMIT_SECONDS,
  ENTERPRISE_MONTHLY_UNITS,
  VALID_RAM_TIERS,
  RAM_TIER_MB,
  COMPUTE_RATE_PER_UNIT,
  STORAGE_RATE_PER_GB,
  STORAGE_INCLUDED_GB,
  RESOURCE_MULTIPLIERS,
  // Helpers (exported for testing)
  calculateCU,
  parseRamTierGB,
  getResourceMultiplier,
};
