/**
 * Cost Management Service — tracks usage, limits, overages, and costs per service.
 *
 * Design: Every metered service registers its cost here. The service is the
 * source of truth for RAW usage; this service aggregates and applies plan
 * limits, overage calculations, and cost projections.
 *
 * When adding a new metered feature:
 *   1. Add entry to SERVICE_REGISTRY below
 *   2. Emit usage events from the service code
 *   3. Update frontend CostManagement page
 */

const { log } = require('../utils/logger');
const { PLAN_LIMITS, METER_RATES, MARGIN_MULTIPLIER } = require('../config/plans');
const db = require('../config/db');

// ── SERVICE REGISTRY ─────────────────────────────────────────────────────
// Every metered service on GenofX. Add new services here.
// cost_unit: what 1 "unit" costs in dollars (before margin)
// cost_display: human-readable unit for UI
const SERVICE_REGISTRY = {
  // Pricing mirrors plans.js / pricing.txt
  // cost_per_unit = real cost per unit ($). overage = markup for free tier.
  // For paid plans: cost = used * cost_per_unit; free plans: hard stop at limit.
  hosting_app:      { label: 'AI Hosting (apps)',        free_limit: 1,    meter: 'count',      cost_per_unit: 1.50,         overage_cost: 0,     unit: 'app',      period: 'month' },
  hosting_ram_256:  { label: 'AI Hosting (RAM)',         free_limit: 0,    meter: 'count',      cost_per_unit: 1.10,         overage_cost: 0,     unit: '256MB',    period: 'month' },
  hosting_build:    { label: 'AI Hosting (build)',       free_limit: 0,    meter: 'count',      cost_per_unit: 0.01,         overage_cost: 0,     unit: 'minute',   period: 'usage' },
  hosting_egress:   { label: 'AI Hosting (egress)',    free_limit: 0,    meter: 'gb',         cost_per_unit: 0.05,         overage_cost: 0,     unit: 'GB',       period: 'usage' },
  compute:          { label: 'Functions (requests)',   free_limit: 10000, meter: 'count',      cost_per_unit: 0.000017,     overage_cost: 0,     unit: 'request',  period: 'month' },
  storage:          { label: 'Storage',                free_limit: 1,    meter: 'gb',         cost_per_unit: 0.08,         overage_cost: 0,     unit: 'GB',       period: 'month' },
  email:            { label: 'Email (sends)',          free_limit: 5,    meter: 'count',      cost_per_unit: 0.0005,       overage_cost: 0,     unit: 'send',     period: 'usage' },
  ai_builder:       { label: 'AI Builder (steps)',     free_limit: PLAN_LIMITS.free.ai_max_steps_per_session, meter: 'count', cost_per_unit: 0.008, overage_cost: 0, unit: 'step', period: 'daily', notes: `${PLAN_LIMITS.free.ai_sessions_daily} free build/day, ${PLAN_LIMITS.free.ai_sessions_monthly}/month; then credit-metered by tokens` },
  pages:            { label: 'Pages (sites)',          free_limit: 10,   meter: 'count',      cost_per_unit: 0,            overage_cost: 0,     unit: 'site',     period: 'count' },
  functions_items:  { label: 'Functions (items)',      free_limit: 100,  meter: 'count',      cost_per_unit: 0,            overage_cost: 0,     unit: 'function', period: 'count' },
};

// ── USAGE FETCHERS ──────────────────────────────────────────────────────────
// Each function returns current usage count for a user.
// These should match the real limits in PLAN_LIMITS.

async function getHostingUsage(userId) {
  const { rows } = await db.query(
    `SELECT COUNT(*) as app_count,
            COALESCE(SUM(ram_limit_mb), 0) as total_ram_mb,
            COUNT(*) FILTER (WHERE status='running') as running_count
     FROM hosting_apps WHERE user_id=$1 AND status != 'deleted'`,
    [userId]
  );
  return rows[0] || { app_count: 0, total_ram_mb: 0, running_count: 0 };
}

async function getComputeUsage(userId) {
  try {
    const { rows } = await db.query(
      `SELECT COALESCE(SUM(invocations), 0) as invocations
       FROM function_invocations WHERE user_id=$1 AND month=DATE_TRUNC('month', NOW())`,
      [userId]
    );
    return { count: parseInt(rows[0]?.invocations || 0) };
  } catch {
    // Table may not exist yet, try service_usage
    try {
      const { rows } = await db.query(
        `SELECT COALESCE(SUM(requests), 0) as requests
         FROM service_usage WHERE user_id=$1 AND service='functions' AND month=DATE_TRUNC('month', NOW())`,
        [userId]
      );
      return { count: parseInt(rows[0]?.requests || 0) };
    } catch {
      return { count: 0 };
    }
  }
}

async function getStorageUsage(userId) {
  try {
    const { rows } = await db.query(
      `SELECT COALESCE(SUM(size), 0) as total_bytes
       FROM drive_files WHERE user_id=$1`,
      [userId]
    );
    return { gb: parseInt(rows[0]?.total_bytes || 0) / (1024 * 1024 * 1024) };
  } catch {
    // Table may not exist
    return { gb: 0 };
  }
}

async function getEmailUsage(userId) {
  try {
    const { rows } = await db.query(
      `SELECT COUNT(*) as sent
       FROM email_logs WHERE user_id=$1 AND direction='outbound' AND created_at >= NOW() - INTERVAL '30 days'`,
      [userId]
    );
    return { count: parseInt(rows[0]?.sent || 0) };
  } catch {
    return { count: 0 };
  }
}

async function getAiBuilderUsage(userId, type = 'daily') {
  try {
    if (type === 'daily') {
      const { rows } = await db.query(
        `SELECT COALESCE(SUM(steps_used), 0) as steps,
                COUNT(DISTINCT session_id) as sessions
         FROM ai_usage_logs WHERE user_id=$1 AND created_at >= NOW() - INTERVAL '1 day'`,
        [userId]
      );
      return { steps: parseInt(rows[0]?.steps || 0), sessions: parseInt(rows[0]?.sessions || 0) };
    }
    const { rows } = await db.query(
      `SELECT COALESCE(SUM(steps_used), 0) as steps
       FROM ai_usage_logs WHERE user_id=$1 AND created_at >= NOW() - INTERVAL '30 days'`,
      [userId]
    );
    return { steps: parseInt(rows[0]?.steps || 0), sessions: 0 };
  } catch {
    // ai_usage_logs table may not exist yet
    return { steps: 0, sessions: 0 };
  }
}

async function getPagesUsage(userId) {
  try {
    const { rows } = await db.query(
      `SELECT COUNT(*) as count FROM user_sites WHERE user_id=$1`,
      [userId]
    );
    return { count: parseInt(rows[0]?.count || 0) };
  } catch {
    return { count: 0 };
  }
}

async function getFunctionsItemsUsage(userId) {
  try {
    const { rows } = await db.query(
      `SELECT COUNT(*) as count FROM user_functions WHERE user_id=$1`,
      [userId]
    );
    return { count: parseInt(rows[0]?.count || 0) };
  } catch {
    return { count: 0 };
  }
}

// ── COST CALCULATION ───────────────────────────────────────────────────────

function calculateCost(serviceKey, usage, plan) {
  const reg = SERVICE_REGISTRY[serviceKey];
  if (!reg) return { cost: 0, overage: 0, limit: 0 };

  const limit = reg.free_limit;
  let used = 0;

  if (reg.meter === 'count') used = usage.count || 0;
  if (reg.meter === 'gb') used = usage.gb || 0;

  // Enterprise/Pro: pay-per-use, unlimited
  if (plan === 'enterprise' || plan === 'pro') {
    const cost = used * (reg.cost_per_unit || 0);
    return { cost, overage: 0, limit: -1, unit: reg.unit };
  }

  // Free tier: past this the build is paid from credits (see services/entitlements.js); with none it is blocked
  if (serviceKey === 'ai_builder') {
    const maxSteps = PLAN_LIMITS.free.ai_max_steps_per_session;
    const maxSessions = PLAN_LIMITS.free.ai_sessions_daily;
    const sessionsOver = Math.max(0, usage.sessions - maxSessions);
    const stepsOver = Math.max(0, usage.steps - maxSteps);
    const overage = Math.max(sessionsOver, stepsOver);
    return { cost: 0, overage, limit: maxSteps, unit: 'steps' };
  }

  const overage = Math.max(0, used - limit);
  return { cost: 0, overage, limit, unit: reg.unit };
}

// ── MAIN API ─────────────────────────────────────────────────────────────

/**
 * Get full cost breakdown for a user across all services.
 */
async function getCostBreakdown(userId) {
  // Get user's plan
  const { rows: uRows } = await db.query(`SELECT plan FROM users WHERE id=$1`, [userId]);
  const plan = uRows[0]?.plan || 'free';

  // Fetch all usage
  const [
    hosting, compute, storage, email, aiBuilder, pages, functions
  ] = await Promise.all([
    getHostingUsage(userId),
    getComputeUsage(userId),
    getStorageUsage(userId),
    getEmailUsage(userId),
    getAiBuilderUsage(userId, 'daily'),
    getPagesUsage(userId),
    getFunctionsItemsUsage(userId),
  ]);

  const services = [];

  // Hosting apps
  const h = calculateCost('hosting_app', { count: hosting.app_count }, plan);
  services.push({
    key: 'hosting_app', label: 'AI Hosting (apps)',
    used: hosting.app_count, limit: h.limit === -1 ? -1 : h.limit, unit: 'apps',
    cost: h.cost, overage: h.overage, period: 'month',
  });

  // Hosting RAM
  const ramCost = plan === 'free'
    ? Math.max(0, hosting.total_ram_mb - 256) / 256 * 1.10
    : (hosting.total_ram_mb / 256) * 1.10;
  services.push({
    key: 'hosting_ram', label: 'AI Hosting (RAM)',
    used: Math.round(hosting.total_ram_mb), limit: plan === 'free' ? 256 : -1,
    unit: 'MB', cost: ramCost, overage: plan === 'free' ? Math.max(0, hosting.total_ram_mb - 256) / 256 : 0, period: 'month',
  });

  // Compute
  const c = calculateCost('compute', compute, plan);
  services.push({
    key: 'compute', label: 'Functions (requests)',
    used: compute.count, limit: c.limit, unit: 'requests',
    cost: c.cost, overage: c.overage, period: 'month',
  });

  // Storage
  const s = calculateCost('storage', storage, plan);
  services.push({
    key: 'storage', label: 'Storage',
    used: parseFloat(storage.gb.toFixed(2)), limit: s.limit, unit: 'GB',
    cost: s.cost, overage: s.overage, period: 'month',
  });

  // Email
  const e = calculateCost('email', email, plan);
  services.push({
    key: 'email', label: 'Email (sends)',
    used: email.count, limit: e.limit, unit: 'sends',
    cost: e.cost, overage: e.overage, period: '30d',
  });

  // AI Builder
  const a = calculateCost('ai_builder', aiBuilder, plan);
  services.push({
    key: 'ai_builder', label: 'AI Builder (today)',
    used: aiBuilder.steps, limit: a.limit, unit: 'steps',
    cost: a.cost, overage: a.overage, period: 'daily',
    notes: `${aiBuilder.sessions} sessions, ${aiBuilder.steps} steps`,
  });

  // Pages
  const pCount = pages.count;
  services.push({
    key: 'pages', label: 'Pages (sites)',
    used: pCount, limit: plan === 'free' ? 10 : -1, unit: 'sites',
    cost: 0, overage: Math.max(0, pCount - (plan === 'free' ? 10 : 0)), period: 'count',
  });

  // Functions items
  const fCount = functions.count;
  services.push({
    key: 'functions', label: 'Functions (items)',
    used: fCount, limit: plan === 'free' ? 100 : -1, unit: 'functions',
    cost: 0, overage: Math.max(0, fCount - (plan === 'free' ? 100 : 0)), period: 'count',
  });

  const totalCost = services.reduce((s, svc) => s + (svc.cost || 0), 0);

  return {
    plan,
    services,
    total_monthly_cost: parseFloat(totalCost.toFixed(2)),
    free_limits: PLAN_LIMITS[plan] || PLAN_LIMITS.free,
  };
}

module.exports = {
  SERVICE_REGISTRY,
  getCostBreakdown,
  getHostingUsage,
  getComputeUsage,
  getStorageUsage,
  getEmailUsage,
  getAiBuilderUsage,
  getPagesUsage,
  getFunctionsItemsUsage,
};
