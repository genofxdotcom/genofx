/**
 * Notion Bridge Service — formats CMS + system data for Notion consumption.
 *
 * All outputs are structured as Notion-friendly JSON:
 * - Databases: arrays of typed properties (title, rich_text, number, select, date, checkbox)
 * - Pages: blocks (heading, paragraph, callout, table, divider)
 * - Embeds: chart-ready time series, KPI cards
 *
 * This service does NOT call the Notion API directly.
 * It formats data so a separate sync automation (worker or scheduled job)
 * can push to Notion via the Notion API.
 *
 * If data sources shift (worker takes over from backend), this service
 * adapts by reading from the best available source.
 */
const db = require('../config/db');
const { log } = require('../utils/logger');

const Q = (sql, params = []) => db.query(sql, params).catch((e) => {
  if (e.code === '42P01') return { rows: [] };
  throw e;
});

// ─── Helpers ───────────────────────────────────────────────────────────────
function nDate(d) {
  if (!d) return null;
  try { return new Date(d).toISOString().split('T')[0]; } catch { return null; }
}
function fmt(d) { return d ? new Date(d).toISOString() : null; }

// ════════════════════════════════════════════════════════════════════════════
// NOTION DATABASE ROW FORMATTERS
// Each returns an object keyed by Notion property names with typed values.
// The sync automation maps these to Notion API property objects.
// ════════════════════════════════════════════════════════════════════════════

/**
 * Business KPI Database — one row per day.
 * Notion database: Date | Users Total | Enterprise | Functions | Sites | AI Projects | Hosting Apps | Credits 30d
 */
async function getBusinessKpiRows(days = 30) {
  const now = new Date();
  const rows = [];

  const [
    totalUsers,
    enterpriseUsers,
    totalFunctions,
    totalSites,
    totalProjects,
    totalHosting,
    creditRevenue,
    signups7d,
  ] = await Promise.all([
    Q(`SELECT count(*) c FROM users`),
    Q(`SELECT count(*) c FROM users WHERE is_advertiser=true`),
    Q(`SELECT count(*) c FROM user_functions`),
    Q(`SELECT count(*) c FROM user_sites`),
    Q(`SELECT count(*) c FROM ai_projects WHERE status NOT IN ('deleted','archived')`),
    Q(`SELECT count(*) c FROM hosting_apps WHERE status!='deleted'`),
    Q(`SELECT SUM(amount_cents)/100 usd FROM credit_transactions WHERE type='topup' AND created_at>=NOW()-INTERVAL'30 days'`),
    Q(`SELECT DATE(created_at) d, COUNT(*) c FROM users WHERE created_at>=NOW()-INTERVAL'7 days' GROUP BY DATE(created_at) ORDER BY d`),
  ]);

  // Build a single "today" row for current snapshot
  rows.push({
    Date: { date: { start: now.toISOString().split('T')[0] } },
    'Total Users': { number: parseInt(totalUsers.rows[0]?.c || 0) },
    Enterprise: { number: parseInt(enterpriseUsers.rows[0]?.c || 0) },
    Functions: { number: parseInt(totalFunctions.rows[0]?.c || 0) },
    Sites: { number: parseInt(totalSites.rows[0]?.c || 0) },
    'AI Projects': { number: parseInt(totalProjects.rows[0]?.c || 0) },
    'Hosting Apps': { number: parseInt(totalHosting.rows[0]?.c || 0) },
    'Credits 30d': { number: parseFloat((creditRevenue.rows[0]?.usd || 0).toFixed(2)) },
    'Signups 7d': { number: signups7d.rows.reduce((s, r) => s + parseInt(r.c), 0) },
    Name: { title: [{ text: { content: now.toISOString().split('T')[0] } }] },
  });

  return rows;
}

/**
 * Hosting Fleet Database — one row per node.
 * Notion database: Name | Region | Provider | RAM Total | RAM Committed | Status | Packing % | Apps Running
 */
async function getHostingFleetRows() {
  const nodes = await Q(`
    SELECT id, name, provider, region, ram_total_mb, ram_committed_mb, status, created_at
    FROM hosting_nodes ORDER BY created_at DESC
  `);

  const appCounts = await Q(`
    SELECT node_id, COUNT(*) c FROM hosting_apps WHERE status IN ('running','building','provisioning') GROUP BY node_id
  `);
  const appCountMap = {};
  for (const r of appCounts.rows) appCountMap[r.node_id] = parseInt(r.c);

  return nodes.rows.map(n => {
    const committed = parseInt(n.ram_committed_mb || 0);
    const total = parseInt(n.ram_total_mb || 0);
    const packing = total ? Math.round((committed / total) * 100) : 0;
    return {
      Name: { title: [{ text: { content: n.name } }] },
      Region: { select: { name: n.region || 'unknown' } },
      Provider: { select: { name: n.provider || 'other' } },
      'RAM Total': { number: total },
      'RAM Committed': { number: committed },
      'Packing %': { number: packing },
      Status: { select: { name: n.status || 'unknown' } },
      'Apps Running': { number: appCountMap[n.id] || 0 },
      'Node ID': { rich_text: [{ text: { content: n.id } }] },
    };
  });
}

/**
 * Hosted Apps Database — one row per app.
 * Notion database: Name | User | Status | Framework | Source | RAM | Domain | Node | Last Deploy
 */
async function getHostedAppsRows(limit = 100) {
  const apps = await Q(`
    SELECT a.id, a.name, a.user_id, a.status, a.framework, a.source_type, a.ram_limit_mb, a.domain, a.node_id, a.last_deploy_at, a.created_at
    FROM hosting_apps a WHERE a.status!='deleted' ORDER BY a.created_at DESC LIMIT $1
  `, [limit]);

  return apps.rows.map(a => ({
    Name: { title: [{ text: { content: a.name } }] },
    User: { rich_text: [{ text: { content: a.user_id?.slice(0, 12) + '...' || 'unknown' } }] },
    Status: { select: { name: a.status || 'unknown' } },
    Framework: { rich_text: [{ text: { content: a.framework || '—' } }] },
    Source: { select: { name: a.source_type || 'unknown' } },
    'RAM MB': { number: parseInt(a.ram_limit_mb || 0) },
    Domain: { url: a.domain ? `https://${a.domain}` : null },
    Node: { rich_text: [{ text: { content: a.node_id?.slice(0, 8) + '...' || '—' } }] },
    'Last Deploy': { date: a.last_deploy_at ? { start: fmt(a.last_deploy_at) } : null },
  }));
}

/**
 * Finance Database — one row per month.
 * Notion database: Month | Polar MRR | Polar Subscribers | AWS Cost | CF Cost | Gross Profit | Margin %
 */
async function getFinanceRows() {
  const rows = [];

  // Current month snapshot
  let polarMrr = 0, polarSubs = 0;
  try {
    const res = await fetch('https://api.polar.sh/v1/organizations/genofx/metrics?start_date=2026-01-01', {
      headers: { Authorization: `Bearer ${process.env.POLAR_API_KEY || ''}` },
    });
    if (res.ok) {
      const p = await res.json();
      polarMrr = (p.mrr || 0) / 100;
      polarSubs = p.subscribers || 0;
    }
  } catch {}

  let awsTotal = 0;
  try {
    const { CostExplorerClient, GetCostAndUsageCommand } = require('@aws-sdk/client-cost-explorer');
    const ce = new CostExplorerClient({ region: 'us-east-1' });
    const end = new Date().toISOString().split('T')[0];
    const start = new Date(Date.now() - 30 * 86400000).toISOString().split('T')[0];
    const result = await ce.send(new GetCostAndUsageCommand({
      TimePeriod: { Start: start, End: end },
      Granularity: 'MONTHLY',
      Metrics: ['UnblendedCost'],
    }));
    awsTotal = parseFloat(result.ResultsByTime?.[0]?.Total?.UnblendedCost?.Amount || 0);
  } catch {}

  const cfCost = 5; // Workers Paid
  const grossProfit = polarMrr - awsTotal - cfCost;
  const margin = polarMrr > 0 ? Math.round((grossProfit / polarMrr) * 100) : 0;

  const now = new Date();
  const monthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

  rows.push({
    Month: { title: [{ text: { content: monthKey } }] },
    'Polar MRR': { number: Math.round(polarMrr * 100) / 100 },
    Subscribers: { number: polarSubs },
    'AWS Cost': { number: Math.round(awsTotal * 100) / 100 },
    'CF Cost': { number: cfCost },
    'Gross Profit': { number: Math.round(grossProfit * 100) / 100 },
    'Margin %': { number: margin },
    Date: { date: { start: `${monthKey}-01` } },
  });

  return rows;
}

/**
 * System Health Database — one row per check.
 * Notion database: Service | Status | Latency ms | Last Checked | Notes
 */
async function getHealthRows() {
  const now = new Date().toISOString();

  const checks = await Promise.allSettled([
    (async () => {
      const t0 = Date.now();
      try { await db.query('SELECT 1'); return { name: 'PostgreSQL (RDS)', ok: true, latency: Date.now() - t0 }; }
      catch (e) { return { name: 'PostgreSQL (RDS)', ok: false, latency: Date.now() - t0, error: e.message }; }
    })(),
    (async () => {
      const t0 = Date.now();
      try { await fetch('http://localhost:5000/api/health', { signal: AbortSignal.timeout(5000) }); return { name: 'API Backend', ok: true, latency: Date.now() - t0 }; }
      catch (e) { return { name: 'API Backend', ok: false, latency: Date.now() - t0 }; }
    })(),
    (async () => {
      const t0 = Date.now();
      try {
        const node = await Q(`SELECT coolify_url FROM hosting_nodes WHERE status='active' ORDER BY created_at DESC LIMIT 1`);
        const url = (node.rows[0]?.coolify_url || 'https://coolify-tunnel.genofx.com/api/v1') + '/health';
        const r = await fetch(url, { signal: AbortSignal.timeout(8000), headers: { 'User-Agent': 'GenofX-Backend/1.0' } });
        return { name: 'Coolify Tunnel', ok: r.ok, latency: Date.now() - t0 };
      }
      catch (e) { return { name: 'Coolify Tunnel', ok: false, latency: Date.now() - t0 }; }
    })(),
    (async () => {
      const t0 = Date.now();
      try { const r = await fetch('https://genofx-api-worker.genofx.workers.dev/api/health/worker', { signal: AbortSignal.timeout(5000) }); return { name: 'CF API Worker', ok: r.ok, latency: Date.now() - t0 }; }
      catch (e) { return { name: 'CF API Worker', ok: false, latency: Date.now() - t0 }; }
    })(),
  ]);

  return checks.map(c => {
    const r = c.status === 'fulfilled' ? c.value : { name: '?', ok: false, latency: 0, error: 'check failed' };
    return {
      Service: { title: [{ text: { content: r.name } }] },
      Status: { select: { name: r.ok ? 'Healthy' : 'Down' } },
      'Latency ms': { number: r.latency },
      'Last Checked': { date: { start: now } },
      Notes: { rich_text: [{ text: { content: r.error || '' } }] },
    };
  });
}

/**
 * Content Calendar Database — blog + changelog items.
 * Notion database: Title | Type | Status | Author | Category | Due/Publish Date
 */
async function getContentCalendarRows() {
  const [blogs, changelogs] = await Promise.all([
    Q(`SELECT title, slug, status, author, published_at, date_created FROM blog_posts ORDER BY date_created DESC LIMIT 20`),
    Q(`SELECT title, slug, type, version, published_at, released_at FROM changelogs ORDER BY COALESCE(published_at, released_at, created_at) DESC LIMIT 20`),
  ]);

  const rows = [];

  for (const b of blogs.rows) {
    rows.push({
      Title: { title: [{ text: { content: b.title } }] },
      Type: { select: { name: 'Blog' } },
      Status: { select: { name: b.status || 'draft' } },
      Author: { rich_text: [{ text: { content: b.author || '—' } }] },
      Category: { select: { name: 'Blog' } },
      'Due Date': { date: b.published_at ? { start: fmt(b.published_at) } : null },
    });
  }

  for (const c of changelogs.rows) {
    rows.push({
      Title: { title: [{ text: { content: c.title } }] },
      Type: { select: { name: 'Changelog' } },
      Status: { select: { name: c.published_at || c.released_at ? 'Published' : 'Draft' } },
      Author: { rich_text: [{ text: { content: c.version || '—' } }] },
      Category: { select: { name: c.type || 'Other' } },
      'Due Date': { date: c.published_at ? { start: fmt(c.published_at) } : (c.released_at ? { start: fmt(c.released_at) } : null) },
    });
  }

  return rows;
}

/**
 * Feedback Triage Database — user feedback for product team.
 * Notion database: Feedback | User | Email | Page | Date | Status
 */
async function getFeedbackRows(limit = 50) {
  const f = await Q(`
    SELECT text, email, username, path, created_at FROM feedbacks
    ORDER BY created_at DESC LIMIT $1
  `, [limit]);

  return f.rows.map((r, i) => ({
    Feedback: { title: [{ text: { content: r.text?.slice(0, 100) || '(empty)' } }] },
    User: { rich_text: [{ text: { content: r.username || r.email || 'anonymous' } }] },
    Page: { url: r.path?.startsWith('http') ? r.path : `https://genofx.com${r.path || ''}` },
    Date: { date: { start: fmt(r.created_at) } },
    Status: { select: { name: 'New' } },
  }));
}

/**
 * Usage Trends — time series for charts.
 * Returns arrays suitable for Notion chart embeds or synced blocks.
 */
async function getUsageTrends(days = 30) {
  const [signups, revenue, errors, functions, pages] = await Promise.all([
    Q(`SELECT DATE(created_at) d, COUNT(*) c FROM users WHERE created_at>=NOW()-($1*INTERVAL'1 day') GROUP BY DATE(created_at) ORDER BY d`, [days]),
    Q(`SELECT DATE(created_at) d, SUM(amount_cents)/100 usd FROM credit_transactions WHERE type='topup' AND created_at>=NOW()-($1*INTERVAL'1 day') GROUP BY DATE(created_at) ORDER BY d`, [days]),
    Q(`SELECT DATE(created_at) d, COUNT(*) c FROM function_invocations WHERE status='error' AND created_at>=NOW()-($1*INTERVAL'1 day') GROUP BY DATE(created_at) ORDER BY d`, [days]),
    Q(`SELECT DATE(created_at) d, COUNT(*) c FROM user_functions WHERE created_at>=NOW()-($1*INTERVAL'1 day') GROUP BY DATE(created_at) ORDER BY d`, [days]),
    Q(`SELECT DATE(created_at) d, COUNT(*) c FROM user_sites WHERE created_at>=NOW()-($1*INTERVAL'1 day') GROUP BY DATE(created_at) ORDER BY d`, [days]),
  ]);

  return {
    signups: signups.rows.map(r => ({ date: r.d, value: parseInt(r.c) })),
    revenue: revenue.rows.map(r => ({ date: r.d, value: parseFloat(r.usd) || 0 })),
    errors: errors.rows.map(r => ({ date: r.d, value: parseInt(r.c) })),
    functions: functions.rows.map(r => ({ date: r.d, value: parseInt(r.c) })),
    pages: pages.rows.map(r => ({ date: r.d, value: parseInt(r.c) })),
  };
}

// ════════════════════════════════════════════════════════════════════════════
// FULL SYNC PAYLOAD
// One call gets everything needed to populate a Notion workspace.
// ════════════════════════════════════════════════════════════════════════════

async function getFullNotionPayload() {
  const [business, fleet, apps, finance, health, content, feedback, trends] = await Promise.allSettled([
    getBusinessKpiRows(),
    getHostingFleetRows(),
    getHostedAppsRows(),
    getFinanceRows(),
    getHealthRows(),
    getContentCalendarRows(),
    getFeedbackRows(),
    getUsageTrends(),
  ]);

  return {
    generated_at: new Date().toISOString(),
    databases: {
      'Business KPIs': business.status === 'fulfilled' ? business.value : [],
      'Hosting Fleet': fleet.status === 'fulfilled' ? fleet.value : [],
      'Hosted Apps': apps.status === 'fulfilled' ? apps.value : [],
      Finance: finance.status === 'fulfilled' ? finance.value : [],
      'System Health': health.status === 'fulfilled' ? health.value : [],
      'Content Calendar': content.status === 'fulfilled' ? content.value : [],
      Feedback: feedback.status === 'fulfilled' ? feedback.value : [],
    },
    charts: trends.status === 'fulfilled' ? trends.value : null,
  };
}

module.exports = {
  getBusinessKpiRows,
  getHostingFleetRows,
  getHostedAppsRows,
  getFinanceRows,
  getHealthRows,
  getContentCalendarRows,
  getFeedbackRows,
  getUsageTrends,
  getFullNotionPayload,
};
