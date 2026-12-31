/**
 * Compute Unit (CU) Service — Token Bucket Load Metering
 * 
 * CU only applies to APP-LEVEL operations (not general API calls).
 * Token bucket: continuous refill, not hourly reset.
 * Both plans have identical limits.
 * Free: throttled when bucket empty.
 * Enterprise: billed for overage when bucket empty.
 */

const { query } = require('../config/db');
const { PLAN_LIMITS, CU_WEIGHTS, TOKEN_BUCKET } = require('../config/plans');
const { log } = require('../utils/logger');

// In-memory token buckets (per workspace)
const buckets = new Map();

/**
 * Get or create a token bucket for a workspace
 */
function getBucket(workspaceId) {
  if (!buckets.has(workspaceId)) {
    buckets.set(workspaceId, {
      tokens: TOKEN_BUCKET.capacity,
      lastRefill: Date.now(),
    });
  }
  const bucket = buckets.get(workspaceId);
  // Refill tokens based on elapsed time
  const now = Date.now();
  const elapsed = (now - bucket.lastRefill) / 60000; // minutes
  const refill = elapsed * TOKEN_BUCKET.refillRate;
  bucket.tokens = Math.min(TOKEN_BUCKET.capacity, bucket.tokens + refill);
  bucket.lastRefill = now;
  return bucket;
}

/**
 * Try to consume CU from workspace bucket.
 * Returns { allowed, overage, currentTokens, consumed }
 * 
 * - Free plan: allowed=false when bucket empty (throttled)
 * - Enterprise plan: allowed=true always, overage tracked for billing
 */
async function consumeCU(workspaceId, operationType, multiplier = 1) {
  const weight = (CU_WEIGHTS[operationType] || CU_WEIGHTS.app_action) * multiplier;
  const bucket = getBucket(workspaceId);
  const plan = await getWorkspacePlan(workspaceId);
  const isEnterprise = plan === 'enterprise';

  if (bucket.tokens >= weight) {
    // Normal consumption
    bucket.tokens -= weight;
    logCUAsync(workspaceId, operationType, weight, false);
    return {
      allowed: true,
      overage: false,
      currentTokens: Math.round(bucket.tokens * 10) / 10,
      consumed: weight,
      capacity: TOKEN_BUCKET.capacity,
    };
  }

  if (isEnterprise) {
    // Enterprise: allow but track overage for billing
    const overageAmount = weight - Math.max(0, bucket.tokens);
    bucket.tokens = Math.max(0, bucket.tokens - weight);
    logCUAsync(workspaceId, operationType, weight, true);
    // Ingest overage event to Polar for billing
    ingestOverageToPolar(workspaceId, overageAmount).catch(() => {});
    return {
      allowed: true,
      overage: true,
      overageAmount,
      currentTokens: Math.round(bucket.tokens * 10) / 10,
      consumed: weight,
      capacity: TOKEN_BUCKET.capacity,
    };
  }

  // Free plan: throttled
  return {
    allowed: false,
    overage: false,
    currentTokens: Math.round(bucket.tokens * 10) / 10,
    consumed: 0,
    capacity: TOKEN_BUCKET.capacity,
    retryAfterSec: Math.ceil(weight / TOKEN_BUCKET.refillRate * 60),
  };
}

/**
 * Get workspace plan from DB
 */
async function getWorkspacePlan(workspaceId) {
  try {
    const ws = await query('SELECT plan FROM workspaces WHERE id = $1', [workspaceId]);
    return ws.rows[0]?.plan || 'free';
  } catch {
    return 'free';
  }
}

/**
 * Get load status for the progress bar UI
 */
async function getLoadStatus(workspaceId) {
  const bucket = getBucket(workspaceId);
  const plan = await getWorkspacePlan(workspaceId);
  const used = TOKEN_BUCKET.capacity - bucket.tokens;
  const percentage = Math.min(100, Math.round((used / TOKEN_BUCKET.capacity) * 100));

  let appBreakdown = [];
  try {
    const breakdown = await query(
      `SELECT app_id, SUM(cu_amount) as total_cu
       FROM cu_usage_log
       WHERE workspace_id = $1 AND created_at > NOW() - INTERVAL '1 hour'
       GROUP BY app_id ORDER BY total_cu DESC LIMIT 10`,
      [workspaceId]
    );
    const totalCU = breakdown.rows.reduce((s, r) => s + parseFloat(r.total_cu), 0);
    appBreakdown = breakdown.rows.map(row => ({
      appId: row.app_id,
      cu: parseFloat(row.total_cu),
      percentage: Math.round((parseFloat(row.total_cu) / Math.max(totalCU, 1)) * 100),
    }));
  } catch {}

  return {
    plan,
    currentTokens: Math.round(bucket.tokens * 10) / 10,
    capacity: TOKEN_BUCKET.capacity,
    used: Math.round(used * 10) / 10,
    percentage,
    refillRate: TOKEN_BUCKET.refillRate,
    status: bucket.tokens <= 0 ? 'empty' : percentage >= 80 ? 'warning' : 'ok',
    overageEnabled: plan === 'enterprise',
    appBreakdown,
  };
}

/**
 * Middleware helper — check CU quota for app operations
 */
async function checkCUQuota(workspaceId, operationType, multiplier = 1) {
  const result = await consumeCU(workspaceId, operationType, multiplier);
  if (!result.allowed) {
    const err = new Error(
      `Load limit reached. Bucket empty. Retry in ~${result.retryAfterSec}s.`
    );
    err.code = 'CU_LIMIT_EXCEEDED';
    err.status = 429;
    err.cuStatus = result;
    throw err;
  }
  return result;
}

/**
 * Log CU usage to PostgreSQL (async, non-blocking)
 */
function logCUAsync(workspaceId, operationType, cuAmount, isOverage, appId = null) {
  query(
    `INSERT INTO cu_usage_log (workspace_id, operation_type, cu_amount, app_id)
     VALUES ($1, $2, $3, $4)`,
    [workspaceId, operationType, cuAmount, appId]
  ).catch(() => {});
}

/**
 * Ingest CU overage event to Polar for enterprise billing
 */
async function ingestOverageToPolar(workspaceId, cuAmount) {
  if (!process.env.POLAR_ACCESS_TOKEN) return;
  try {
    const { Polar } = require('@polar-sh/sdk');
    const polar = new Polar({ accessToken: process.env.POLAR_ACCESS_TOKEN });
    const ws = await query(
      'SELECT polar_customer_id FROM workspaces WHERE id = $1',
      [workspaceId]
    );
    const customerId = ws.rows[0]?.polar_customer_id;
    if (!customerId) return;
    await polar.events.ingest({
      events: [{
        customerId,
        name: 'compute_units',
        metadata: { cu_amount: cuAmount },
      }],
    });
  } catch (e) {
    log.warn('[CU] Polar overage ingest failed', { error: e.message });
  }
}

module.exports = {
  consumeCU,
  getLoadStatus,
  checkCUQuota,
  getBucket,
  getWorkspacePlan,
  CU_WEIGHTS,
};
