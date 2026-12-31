/**
 * Status Service — System-wide health + business metrics aggregator.
 *
 * Single source of truth for the "Digital Hub" dashboard (Notion embeds).
 * Caches expensive queries (Polar API, AWS Cost Explorer) for 5 min.
 * All endpoints return structured data suitable for visualization.
 *
 * Caches:
 *   - polar_revenue    (300s) — Polar MRR, subs, transactions
 *   - aws_costs        (300s) — AWS Cost Explorer (last 30d)
 *   - system_health    (30s)  — DB, tunnel, Coolify, backend
 *   - hosting_fleet    (30s)  — Node packing, app status
 *   - business_kpis    (60s)  — Users, projects, functions, hosting apps
 */
const db = require('../config/db');
const { log } = require('../utils/logger');

const CACHE = new Map();
const TTL_MS = {
  system_health: 30000,
  hosting_fleet: 30000,
  business_kpis: 60000,
  polar_revenue: 300000,
  aws_costs: 300000,
};

function get(key) {
  const entry = CACHE.get(key);
  if (!entry) return null;
  if (Date.now() - entry.ts > (TTL_MS[key] || 60000)) { CACHE.delete(key); return null; }
  return entry.data;
}
function set(key, data) { CACHE.set(key, { data, ts: Date.now() }); }

function q(sql, params = []) {
  return db.query(sql, params).catch((e) => {
    if (e.code === '42P01') return { rows: [] };
    throw e;
  });
}

async function fetchPolar(urlPath) {
  try {
    const res = await fetch(`https://api.polar.sh/v1${urlPath}`, {
      headers: { Authorization: `Bearer ${process.env.POLAR_API_KEY || ''}` },
    });
    if (!res.ok) return null;
    return await res.json();
  } catch { return null; }
}

async function fetchAwsCosts() {
  try {
    const { CostExplorerClient, GetCostAndUsageCommand } = require('@aws-sdk/client-cost-explorer');
    const ce = new CostExplorerClient({ region: 'us-east-1' });
    const end = new Date().toISOString().split('T')[0];
    const start = new Date(Date.now() - 30 * 86400000).toISOString().split('T')[0];
    const result = await ce.send(new GetCostAndUsageCommand({
      TimePeriod: { Start: start, End: end },
      Granularity: 'MONTHLY',
      Metrics: ['UnblendedCost'],
      GroupBy: [{ Type: 'DIMENSION', Key: 'SERVICE' }],
    }));
    const groups = result.ResultsByTime?.[0]?.Groups || [];
    const services = groups.map(g => ({
      name: g.Keys[0].replace('Amazon ', '').replace('AWS ', ''),
      cost: parseFloat(g.Metrics.UnblendedCost.Amount),
    })).filter(s => s.cost > 0.01).sort((a, b) => b.cost - a.cost);
    const total = services.reduce((s, x) => s + x.cost, 0);
    return { total, services: services.slice(0, 10) };
  } catch (e) {
    log.warn('[status] AWS cost fetch failed', { error: e.message });
    return { total: 0, services: [] };
  }
}

async function checkDb() {
  const t0 = Date.now();
  try { await db.query('SELECT 1'); return { ok: true, latency_ms: Date.now() - t0 }; }
  catch (e) { return { ok: false, latency_ms: Date.now() - t0, error: e.message }; }
}

async function checkCoolifyTunnel() {
  const t0 = Date.now();
  try {
    // Read the active Coolify node URL from the DB so the health check survives hostname changes
    const node = await db.query("SELECT id, aws_instance_id, coolify_url FROM hosting_nodes WHERE status='active' ORDER BY created_at DESC LIMIT 1");
    const row = node.rows[0];
    if (!row) return { ok: false, latency_ms: Date.now() - t0, error: 'no active hosting node' };
    // Direct-Docker nodes are identified by EC2 instance id; Coolify health only for rows without one.
    if (row.aws_instance_id) return { ok: true, latency_ms: Date.now() - t0, node: row.aws_instance_id };
    if (!row.coolify_url) return { ok: false, latency_ms: Date.now() - t0, error: 'active node has no instance id or coolify url' };
    const url = row.coolify_url + '/health';
    const res = await fetch(url, { signal: AbortSignal.timeout(8000), headers: { 'User-Agent': 'GenofX-Backend/1.0' } });
    return { ok: res.ok, latency_ms: Date.now() - t0, status: res.status };
  } catch (e) { return { ok: false, latency_ms: Date.now() - t0, error: e.message }; }
}

async function checkBackend() {
  const t0 = Date.now();
  try {
    const res = await fetch('http://localhost:5000/api/health', { signal: AbortSignal.timeout(5000) });
    return { ok: res.ok, latency_ms: Date.now() - t0, status: res.status };
  } catch { return { ok: false, latency_ms: Date.now() - t0 }; }
}

async function checkCloudflareWorkers() {
  const t0 = Date.now();
  try {
    const res = await fetch('https://genofx-api-worker.genofx.workers.dev/api/health/worker', { signal: AbortSignal.timeout(5000) });
    return { ok: res.ok, latency_ms: Date.now() - t0 };
  } catch { return { ok: false, latency_ms: Date.now() - t0 }; }
}

// ═════════════════════════════════════════════════════════════════════════════
// PUBLIC API
// ═════════════════════════════════════════════════════════════════════════════

/**
 * Full system health — DB, backend, tunnel, Coolify, workers.
 * Suitable for embedding in Notion status dashboards.
 */
async function getSystemHealth() {
  const cached = get('system_health');
  if (cached) return cached;

  const [db, backend, tunnel, workers] = await Promise.all([
    checkDb(), checkBackend(), checkCoolifyTunnel(), checkCloudflareWorkers(),
  ]);

  const overall = [db, backend, tunnel, workers].every(c => c.ok) ? 'healthy'
                : [db, backend, tunnel, workers].filter(c => c.ok).length >= 2 ? 'degraded'
                : 'critical';

  const data = {
    overall,
    checked_at: new Date().toISOString(),
    services: {
      database:   { ...db,   name: 'PostgreSQL (RDS)' },
      backend:    { ...backend, name: 'API Backend (Lightsail)' },
      coolify:    { ...tunnel, name: 'Coolify (Tunnel)' },
      workers:    { ...workers, name: 'CF Workers' },
    },
    uptime_hint: overall === 'healthy' ? 'All systems operational'
               : overall === 'degraded' ? 'Some services degraded — investigating'
               : 'Multiple outages detected',
  };
  set('system_health', data);
  return data;
}

/**
 * Business KPIs — user growth, project counts, revenue indicators.
 * This is what owners/investors look at. No technical detail.
 */
async function getBusinessKPIs() {
  const cached = get('business_kpis');
  if (cached) return cached;

  const [users, enterprise, functions, sites, aiProjects, hosting, signups7d, revenue] = await Promise.all([
    q(`SELECT count(*) c FROM users`),
    q(`SELECT count(*) c FROM users WHERE is_advertiser=true`),
    q(`SELECT count(*) c FROM user_functions`),
    q(`SELECT count(*) c FROM user_sites`),
    q(`SELECT count(*) c FROM ai_projects WHERE status NOT IN ('deleted','archived')`),
    q(`SELECT count(*) c FROM hosting_apps WHERE status!='deleted'`),
    q(`SELECT DATE(created_at) d, COUNT(*) c FROM users WHERE created_at>=NOW()-INTERVAL'7 days' GROUP BY DATE(created_at) ORDER BY d`),
    q(`SELECT SUM(amount_cents) c FROM credit_transactions WHERE type='topup' AND created_at>=NOW()-INTERVAL'30 days'`),
  ]);

  const data = {
    as_of: new Date().toISOString(),
    users: {
      total: parseInt(users.rows[0]?.c || 0),
      enterprise: parseInt(enterprise.rows[0]?.c || 0),
      signups_7d: signups7d.rows.map(r => ({ date: r.d, count: parseInt(r.c) })),
      growth_pct: 0, // needs historical data
    },
    assets: {
      functions: parseInt(functions.rows[0]?.c || 0),
      sites: parseInt(sites.rows[0]?.c || 0),
      ai_projects: parseInt(aiProjects.rows[0]?.c || 0),
      hosting_apps: parseInt(hosting.rows[0]?.c || 0),
    },
    revenue: {
      credits_30d_usd: parseInt(revenue.rows[0]?.c || 0) / 100,
      // MRR from Polar added later if available
    },
  };
  set('business_kpis', data);
  return data;
}

/**
 * Hosting fleet status — node packing, app distribution, economics.
 * For ops + CTO / technical leadership.
 */
async function getHostingFleet() {
  const cached = get('hosting_fleet');
  if (cached) return cached;

  const APP_PRICE_CENTS = 150;
  const MARGIN_MULTIPLIER = 5;
  const APP_COST_CENTS = Math.round(APP_PRICE_CENTS / MARGIN_MULTIPLIER);

  const [nodes, appsByStatus, ramRunning, deploys] = await Promise.all([
    q(`SELECT COALESCE(SUM(ram_total_mb),0) total, COALESCE(SUM(ram_committed_mb),0) committed, COUNT(*) active FROM hosting_nodes WHERE status='active'`),
    q(`SELECT status, COUNT(*) c FROM hosting_apps WHERE status!='deleted' GROUP BY status`),
    q(`SELECT COALESCE(SUM(ram_limit_mb),0) ram FROM hosting_apps WHERE status='running'`),
    q(`SELECT COUNT(*) c FROM hosting_deployments WHERE created_at>=NOW()-INTERVAL'24 hours'`),
  ]);

  const ramTotal = parseInt(nodes.rows[0]?.total || 0, 10);
  const ramCommitted = parseInt(nodes.rows[0]?.committed || 0, 10);
  const statusMap = {};
  for (const r of appsByStatus.rows) statusMap[r.status] = parseInt(r.c, 10);
  const running = statusMap.running || 0;

  const data = {
    checked_at: new Date().toISOString(),
    fleet: {
      nodes: parseInt(nodes.rows[0]?.active || 0),
      ram_total_mb: ramTotal,
      ram_committed_mb: ramCommitted,
      packing_pct: ramTotal ? Math.round((ramCommitted / ramTotal) * 100) : 0,
      capacity_alert: ramTotal ? ((ramCommitted / ramTotal) * 100) > 80 : false,
    },
    apps: statusMap,
    economics: {
      mrr_usd: ((running * APP_PRICE_CENTS) / 100).toFixed(2),
      cost_usd: ((running * APP_COST_CENTS) / 100).toFixed(2),
      margin_pct: 80,
    },
    activity: {
      deployments_24h: parseInt(deploys.rows[0]?.c || 0),
    },
  };
  set('hosting_fleet', data);
  return data;
}

/**
 * Polar.sh revenue metrics — MRR, subscribers, transactions.
 * Cached heavily; calls Polar API directly.
 */
async function getPolarRevenue() {
  const cached = get('polar_revenue');
  if (cached) return cached;

  const metrics = await fetchPolar('/organizations/genofx/metrics?start_date=2026-01-01');
  const data = {
    checked_at: new Date().toISOString(),
    mrr_usd: metrics?.mrr ? metrics.mrr / 100 : 0,
    subscribers: metrics?.subscribers || 0,
    gross_usd: metrics?.mrr ? metrics.mrr / 100 : 0,
    estimated_fees_usd: metrics?.mrr ? (metrics.mrr * 0.08) / 100 : 0,
    net_usd: metrics?.mrr ? (metrics.mrr * 0.92) / 100 : 0,
    source: 'polar.sh',
    currency: 'USD',
  };
  set('polar_revenue', data);
  return data;
}

/**
 * AWS costs — last 30 days, by service.
 * Cached heavily; calls AWS Cost Explorer.
 */
async function getAwsCosts() {
  const cached = get('aws_costs');
  if (cached) return cached;
  const costs = await fetchAwsCosts();
  const data = { checked_at: new Date().toISOString(), ...costs };
  set('aws_costs', data);
  return data;
}

/**
 * Full office snapshot — combines ALL metrics into one payload.
 * Designed for Notion embed / daily digest.
 */
async function getOfficeSnapshot() {
  const [health, kpis, fleet, revenue, aws] = await Promise.allSettled([
    getSystemHealth(), getBusinessKPIs(), getHostingFleet(), getPolarRevenue(), getAwsCosts(),
  ]);

  return {
    generated_at: new Date().toISOString(),
    health:   health.status === 'fulfilled' ? health.value : null,
    business: kpis.status === 'fulfilled' ? kpis.value : null,
    hosting:  fleet.status === 'fulfilled' ? fleet.value : null,
    revenue:  revenue.status === 'fulfilled' ? revenue.value : null,
    costs:    aws.status === 'fulfilled' ? aws.value : null,
  };
}

// ═════════════════════════════════════════════════════════════════════════════
// AGGREGATE STREAMS (for charts / time series)
// ═════════════════════════════════════════════════════════════════════════════

/** Signup trend — last N days */
async function getSignupTrend(days = 30) {
  const rows = await q(`
    SELECT DATE(created_at) d, COUNT(*) c FROM users
    WHERE created_at >= NOW() - ($1 * INTERVAL '1 day')
    GROUP BY DATE(created_at) ORDER BY d
  `, [days]);
  return rows.map(r => ({ date: r.d, signups: parseInt(r.c) }));
}

/** Revenue trend — last N days (credit topups) */
async function getRevenueTrend(days = 30) {
  const rows = await q(`
    SELECT DATE(created_at) d, SUM(amount_cents)/100 usd FROM credit_transactions
    WHERE type='topup' AND created_at >= NOW() - ($1 * INTERVAL '1 day')
    GROUP BY DATE(created_at) ORDER BY d
  `, [days]);
  return rows.map(r => ({ date: r.d, revenue: parseFloat(r.usd) }));
}

/** Error trend — last N days */
async function getErrorTrend(days = 7) {
  const rows = await q(`
    SELECT DATE(created_at) d, COUNT(*) c FROM function_invocations
    WHERE status='error' AND created_at >= NOW() - ($1 * INTERVAL '1 day')
    GROUP BY DATE(created_at) ORDER BY d
  `, [days]);
  return rows.map(r => ({ date: r.d, errors: parseInt(r.c) }));
}

module.exports = {
  getSystemHealth,
  getBusinessKPIs,
  getHostingFleet,
  getPolarRevenue,
  getAwsCosts,
  getOfficeSnapshot,
  getSignupTrend,
  getRevenueTrend,
  getErrorTrend,
};
