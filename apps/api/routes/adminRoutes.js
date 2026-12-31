const { sendError } = require('../utils/sendError');
/**
 * Admin Routes — CMS panel data endpoints
 * GET /api/admin/finance/overview — AWS costs + Polar revenue + profit
 * GET /api/admin/dashboard/stats — KPIs for dashboard
 * GET /api/admin/devops/health — service health checks
 */
const express = require('express');
const router = express.Router();
const db = require('../config/db');
const { log } = require('../utils/logger');
const multer = require('multer');
const crypto = require('crypto');
const { PutObjectCommand, DeleteObjectCommand } = require('@aws-sdk/client-s3');
const { storageClient, BUCKETS } = require('../config/storage');

const MEDIA_PREFIX = 'cms-media/';
const mediaUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024 } }); // 25MB

const requireAdmin = require('../middleware/requireAdmin');

// ─── Dashboard Stats ─────────────────────────────────────────────────────────
router.get('/dashboard/stats', requireAdmin, async (req, res) => {
  try {
    const [users, enterprise, functions, sites, projects] = await Promise.all([
      db.query(`SELECT count(*) as cnt FROM users`).catch(() => ({ rows: [{ cnt: 0 }] })),
      db.query(`SELECT count(*) as cnt FROM users WHERE plan='enterprise'`).catch(() => ({ rows: [{ cnt: 0 }] })),
      db.query(`SELECT count(*) as cnt FROM user_functions`).catch(() => ({ rows: [{ cnt: 0 }] })),
      db.query(`SELECT count(*) as cnt FROM user_sites`).catch(() => ({ rows: [{ cnt: 0 }] })),
      db.query(`SELECT count(*) as cnt FROM ai_projects`).catch(() => ({ rows: [{ cnt: 0 }] })),
    ]);

    // Signups last 7 days
    let signups_7d = [];
    try {
      const signupResult = await db.query(`
        SELECT DATE(created_at) as date, COUNT(*) as count
        FROM users
        WHERE created_at >= NOW() - INTERVAL '7 days'
        GROUP BY DATE(created_at)
        ORDER BY date ASC
      `);
      // Fill missing days
      for (let i = 6; i >= 0; i--) {
        const d = new Date(); d.setDate(d.getDate() - i);
        const dateStr = d.toISOString().split('T')[0];
        const match = signupResult.rows.find(r => r.date && (r.date.toISOString ? r.date.toISOString().split('T')[0] : String(r.date)) === dateStr);
        signups_7d.push({ date: d.toLocaleDateString('en', { weekday: 'short' }), count: parseInt(match?.count || '0', 10) });
      }
    } catch { signups_7d = []; }

    // Function invocations last 7 days
    let invocations_7d = [];
    try {
      const invResult = await db.query(`
        SELECT DATE(created_at) as date, COUNT(*) as count
        FROM function_invocations
        WHERE created_at >= NOW() - INTERVAL '7 days'
        GROUP BY DATE(created_at)
        ORDER BY date ASC
      `);
      for (let i = 6; i >= 0; i--) {
        const d = new Date(); d.setDate(d.getDate() - i);
        const dateStr = d.toISOString().split('T')[0];
        const match = invResult.rows.find(r => r.date && (r.date.toISOString ? r.date.toISOString().split('T')[0] : String(r.date)) === dateStr);
        invocations_7d.push({ date: d.toLocaleDateString('en', { weekday: 'short' }), count: parseInt(match?.count || '0', 10) });
      }
    } catch { invocations_7d = []; }

    res.json({
      total_users: parseInt(users.rows[0].cnt),
      enterprise_users: parseInt(enterprise.rows[0].cnt),
      total_functions: parseInt(functions.rows[0].cnt),
      total_sites: parseInt(sites.rows[0].cnt),
      total_ai_projects: parseInt(projects.rows[0].cnt),
      compute_today: 0,
      signups_7d,
      invocations_7d,
    });
  } catch (e) { res.json({ total_users: 0, signups_7d: [], invocations_7d: [] }); }
});

// ─── Finance Overview (dynamic) ──────────────────────────────────────────────
router.get('/finance/overview', requireAdmin, async (req, res) => {
  try {
    // Revenue is what the credit ledger ACTUALLY charged (no subscriptions exist — the platform is credit-only).
    //   usage charges  (type='usage')        = recognized usage revenue
    //   unlock fees    (type='unlock_item')  = recognized item-unlock revenue
    //   top-ups        (type='topup')        = cash in (Polar checkout); fees estimated at ~8%
    //   balances       (users.credit_balance_cents) = unspent credit we owe users (liability)
    const ledger = await db.query(`
      SELECT
        COALESCE(-SUM(amount_cents) FILTER (WHERE type='usage' AND created_at >= NOW() - INTERVAL '30 days'), 0)::float AS usage_cents,
        COALESCE(-SUM(amount_cents) FILTER (WHERE type='unlock_item' AND created_at >= NOW() - INTERVAL '30 days'), 0)::float AS unlock_cents,
        COALESCE(SUM(amount_cents) FILTER (WHERE type='topup' AND created_at >= NOW() - INTERVAL '30 days'), 0)::float AS topup_cents
      FROM credit_transactions`).catch(() => ({ rows: [{ usage_cents: 0, unlock_cents: 0, topup_cents: 0 }] }));
    const bal = await db.query(`SELECT COALESCE(SUM(credit_balance_cents), 0)::float AS liability_cents FROM users`).catch(() => ({ rows: [{ liability_cents: 0 }] }));
    const L = ledger.rows[0] || {};
    const usageRevenue = (L.usage_cents || 0) / 100;
    const unlockRevenue = (L.unlock_cents || 0) / 100;
    const topupGross = (L.topup_cents || 0) / 100;
    const polarFees = topupGross * 0.08;
    const polarData = {
      gross: topupGross, fees: polarFees, net: topupGross - polarFees,
      mrr: 0, subscribers: 0, // no subscriptions exist; kept for response-shape compatibility
    };
    const creditLiability = (bal.rows[0]?.liability_cents || 0) / 100;

    // Get AWS cost (last 30 days via Cost Explorer)
    let awsCost = { total: 0, services: [] };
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
      awsCost.services = groups.map(g => ({
        service: g.Keys[0].replace('Amazon ', '').replace('AWS ', ''),
        cost: parseFloat(g.Metrics.UnblendedCost.Amount),
      })).filter(s => s.cost > 0.01).sort((a, b) => b.cost - a.cost);
      awsCost.total = awsCost.services.reduce((s, x) => s + x.cost, 0);
    } catch (e) {
      log.warn('[Finance] AWS Cost Explorer failed:', e.message);
    }

    // Cloudflare cost (fixed — Workers Paid $5/mo)
    const cfCost = 5;

    // Calculate profit
    const totalCost = awsCost.total + cfCost;
    const revenue = usageRevenue + unlockRevenue;
    const profit = revenue - totalCost - polarData.fees; // processing fees are a real cost of collecting credits
    const margin = revenue > 0 ? Math.round((profit / revenue) * 100) : 0;

    res.json({
      revenue: Math.round(revenue * 100) / 100,
      aws_cost: Math.round(awsCost.total * 100) / 100,
      cf_cost: cfCost,
      net_profit: Math.round(profit * 100) / 100,
      margin,
      mrr: polarData.mrr,
      polar_fees: Math.round(polarData.fees * 100) / 100,
      polar_gross: polarData.gross,
      polar_net: polarData.net,
      usage_revenue_30d: Math.round(usageRevenue * 100) / 100,
      unlock_revenue_30d: Math.round(unlockRevenue * 100) / 100,
      credit_liability: Math.round(creditLiability * 100) / 100,
      stripe_fees: Math.round(polarData.gross * 0.03 * 100) / 100,
      other_costs: 0,
      aws_services: awsCost.services.map(s => ({
        service: s.service,
        cost: Math.round(s.cost * 100) / 100,
        percent: awsCost.total > 0 ? Math.round((s.cost / awsCost.total) * 100) : 0,
        usage: '—',
        trend: 'stable',
      })),
      cost_breakdown: [
        ...awsCost.services.slice(0, 5).map(s => ({ name: s.service, value: Math.round(s.cost * 100) / 100 })),
        { name: 'Cloudflare', value: cfCost },
      ],
      monthly_pnl: [], // TODO: historical data
      manual_costs: [
        { name: 'genofx.com domain', cost: 1, category: 'domain' },
        { name: 'genofx.page domain', cost: 1, category: 'domain' },
        { name: 'CF Workers Paid', cost: 5, category: 'hosting' },
      ],
    });
  } catch (e) {
    sendError(res, e, 'adminRoutes');
  }
});

// ─── DevOps Health ───────────────────────────────────────────────────────────
router.get('/devops/health', requireAdmin, async (req, res) => {
  const checks = await Promise.allSettled([
    checkUrl('ECS API', 'http://localhost:5000/api/health/ready'),
    checkUrl('RDS', null, async () => { await db.query('SELECT 1'); return true; }),
    checkUrl('CF Pages (dash)', 'https://dash.genofx.com'),
    checkUrl('CF Pages (lumina)', 'https://genofx.com'),
  ]);
  res.json({ services: checks.map(c => c.status === 'fulfilled' ? c.value : { name: '?', status: 'down' }) });
});

async function checkUrl(name, url, customFn) {
  const start = Date.now();
  try {
    if (customFn) { await customFn(); return { name, status: 'healthy', latency_ms: Date.now() - start }; }
    const r = await fetch(url, { signal: AbortSignal.timeout(5000) });
    return { name, status: r.ok ? 'healthy' : 'degraded', latency_ms: Date.now() - start };
  } catch { return { name, status: 'down', latency_ms: Date.now() - start }; }
}



// ─── CMS CRUD Resources ──────────────────────────────────────────────────────

router.get('/functions', requireAdmin, async (req, res) => {
  try {
    const { page = 1, limit = 25 } = req.query;
    const offset = (parseInt(page) - 1) * parseInt(limit);
    const [data, count] = await Promise.all([
      db.query(`SELECT * FROM user_functions ORDER BY created_at DESC LIMIT $1 OFFSET $2`, [parseInt(limit), offset]),
      db.query(`SELECT count(*) as total FROM user_functions`),
    ]);
    res.json({ data: data.rows, total: parseInt(count.rows[0].total) });
  } catch (e) {
    if (e.code === '42P01') return res.json({ data: [], total: 0 });
    res.status(500).json({ error: 'Failed to fetch functions', detail: e.message });
  }
});

router.get('/sites', requireAdmin, async (req, res) => {
  try {
    const { page = 1, limit = 25 } = req.query;
    const offset = (parseInt(page) - 1) * parseInt(limit);
    const [data, count] = await Promise.all([
      db.query(`SELECT * FROM user_sites ORDER BY created_at DESC LIMIT $1 OFFSET $2`, [parseInt(limit), offset]),
      db.query(`SELECT count(*) as total FROM user_sites`),
    ]);
    res.json({ data: data.rows, total: parseInt(count.rows[0].total) });
  } catch (e) {
    if (e.code === '42P01') return res.json({ data: [], total: 0 });
    res.status(500).json({ error: 'Failed to fetch sites', detail: e.message });
  }
});

router.get('/ai-projects', requireAdmin, async (req, res) => {
  try {
    const { page = 1, limit = 25 } = req.query;
    const offset = (parseInt(page) - 1) * parseInt(limit);
    const [data, count] = await Promise.all([
      db.query(`SELECT * FROM ai_projects ORDER BY created_at DESC LIMIT $1 OFFSET $2`, [parseInt(limit), offset]),
      db.query(`SELECT count(*) as total FROM ai_projects`),
    ]);
    res.json({ data: data.rows, total: parseInt(count.rows[0].total) });
  } catch (e) {
    if (e.code === '42P01') return res.json({ data: [], total: 0 });
    res.status(500).json({ error: 'Failed to fetch ai-projects', detail: e.message });
  }
});

// Workflows — discontinued, return empty stub
router.get('/workflows', requireAdmin, (req, res) => {
  res.json({ data: [], total: 0 });
});

router.get('/jobs', requireAdmin, async (req, res) => {
  try {
    const { page = 1, limit = 25 } = req.query;
    const offset = (parseInt(page) - 1) * parseInt(limit);
    const [data, count] = await Promise.all([
      db.query(`SELECT * FROM user_jobs ORDER BY created_at DESC LIMIT $1 OFFSET $2`, [parseInt(limit), offset]),
      db.query(`SELECT count(*) as total FROM user_jobs`),
    ]);
    res.json({ data: data.rows, total: parseInt(count.rows[0].total) });
  } catch (e) {
    if (e.code === '42P01') return res.json({ data: [], total: 0 });
    res.status(500).json({ error: 'Failed to fetch jobs', detail: e.message });
  }
});

// ─── Collection Data + Stats (generic handler for CMS collection pages) ──────
const COLLECTION_TABLE_MAP = {
  users: 'users',
  credit_transactions: 'credit_transactions',
  credit_coupons: 'credit_coupons',
  user_functions: 'user_functions',
  user_sites: 'user_sites',
  ai_projects: 'ai_projects',
  ai_models: 'ai_models',
  feedbacks: 'feedbacks',
  github_connections: 'github_connections',
  service_usage: 'service_usage',
  // AI Hosting fleet + apps (admin can register nodes here — go-live step 3)
  hosting_nodes: 'hosting_nodes',
  hosting_apps: 'hosting_apps',
  hosting_deployments: 'hosting_deployments',
  marketplace_apps: 'marketplace_apps',
  cms_media: 'cms_media',
  // Durable Object databases registry (user SQLite DBs; see services/doDatabase.js)
  do_databases: 'do_databases',
  // legacy stubs (table may not exist — handled gracefully)
  feedback: 'feedbacks',
  function_invocations: 'function_invocations',
  feature_flags: 'feature_flags',
};

// ── Per-collection scope guard ────────────────────────────────────────────────
// Owner + admin: unrestricted. Member: only their allowed_collections. role 'none'
// (authenticated but not on the team and owner is configured): denied.
// req.console is set by requireAdmin. When team isn't configured, console.role is
// 'admin' so this is a no-op (back-compat).
function scopeGuard(req, res, next) {
  const c = req.console;
  if (!c) return next(); // requireAdmin didn't attach (shouldn't happen) — don't block
  if (c.isOwner || c.role === 'admin' || c.role === 'owner' || c.role === 'superuser') return next();
  if (c.role === 'member') {
    const table = req.params.table;
    const allowed = Array.isArray(c.allowedCollections) ? c.allowedCollections : [];
    // Match the grant against ALL aliases of this collection so a member granted a
    // collection is never wrongly denied over an id/table-name mismatch: the URL key,
    // its real table name, and (for the reverse) any map key that points to the same
    // real table. Kills the whole "granted but still 403" class (e.g. feedback/feedbacks).
    const real = COLLECTION_TABLE_MAP[table] || CONTENT_TABLE_MAP[table] || table;
    const aliases = new Set([table, real]);
    for (const [k, v] of Object.entries(COLLECTION_TABLE_MAP)) if (v === real) aliases.add(k);
    for (const [k, v] of Object.entries(CONTENT_TABLE_MAP)) if (v === real) aliases.add(k);
    if (table && allowed.some(a => aliases.has(a))) return next();
    return res.status(403).json({ error: 'You do not have access to this collection', collection: table });
  }
  return res.status(403).json({ error: 'No console access' });
}

router.get('/collections/:table/stats', requireAdmin, scopeGuard, async (req, res) => {
  const { table } = req.params;
  const realTable = COLLECTION_TABLE_MAP[table];

  // Discontinued collections — return empty stats
  if (['workflow_runs', 'integration_providers', 'user_integrations'].includes(table)) {
    return res.json({ total: 0, note: 'Discontinued' });
  }

  if (!realTable) {
    // Unknown collection — return zero stats gracefully
    return res.json({ total: 0 });
  }

  try {
    const countResult = await db.query(`SELECT COUNT(*) as total FROM ${realTable}`);
    const total = parseInt(countResult.rows[0]?.total || '0', 10);
    const stats = { total };

    // Add collection-specific stats
    if (table === 'function_invocations') {
      try {
        const [success, errors, avgDur] = await Promise.all([
          db.query(`SELECT COUNT(*) as cnt FROM ${realTable} WHERE status = 'success'`).catch(() => ({ rows: [{ cnt: 0 }] })),
          db.query(`SELECT COUNT(*) as cnt FROM ${realTable} WHERE status = 'error'`).catch(() => ({ rows: [{ cnt: 0 }] })),
          db.query(`SELECT COALESCE(AVG(duration_ms), 0) as avg FROM ${realTable}`).catch(() => ({ rows: [{ avg: 0 }] })),
        ]);
        stats.success = parseInt(success.rows[0].cnt, 10);
        stats.errors = parseInt(errors.rows[0].cnt, 10);
        stats.avg_duration = Math.round(parseFloat(avgDur.rows[0].avg));
      } catch {}
    } else if (table === 'subscriptions') {
      try {
        const [active, cancelled] = await Promise.all([
          db.query(`SELECT COUNT(*) as cnt FROM ${realTable} WHERE status = 'active'`).catch(() => ({ rows: [{ cnt: 0 }] })),
          db.query(`SELECT COUNT(*) as cnt FROM ${realTable} WHERE status = 'cancelled'`).catch(() => ({ rows: [{ cnt: 0 }] })),
        ]);
        stats.active = parseInt(active.rows[0].cnt, 10);
        stats.cancelled = parseInt(cancelled.rows[0].cnt, 10);
        stats.mrr = 0; // Credits system, no recurring revenue from subs
      } catch {}
    } else if (table === 'feedback') {
      try {
        const todayResult = await db.query(`SELECT COUNT(*) as cnt FROM ${realTable} WHERE created_at >= CURRENT_DATE`).catch(() => ({ rows: [{ cnt: 0 }] }));
        stats.today = parseInt(todayResult.rows[0].cnt, 10);
        stats.positive = 0;
        stats.negative = 0;
      } catch {}
    } else if (table === 'service_usage') {
      try {
        const [compute, storage, ai] = await Promise.all([
          db.query(`SELECT COUNT(*) as cnt FROM ${realTable} WHERE service = 'compute'`).catch(() => ({ rows: [{ cnt: 0 }] })),
          db.query(`SELECT COUNT(*) as cnt FROM ${realTable} WHERE service = 'storage'`).catch(() => ({ rows: [{ cnt: 0 }] })),
          db.query(`SELECT COUNT(*) as cnt FROM ${realTable} WHERE service = 'ai'`).catch(() => ({ rows: [{ cnt: 0 }] })),
        ]);
        stats.compute = parseInt(compute.rows[0].cnt, 10);
        stats.storage = parseInt(storage.rows[0].cnt, 10);
        stats.ai = parseInt(ai.rows[0].cnt, 10);
      } catch {}
    } else if (table === 'users') {
      try {
        const [total, paid, active, storage] = await Promise.all([
          db.query(`SELECT COUNT(*) as cnt FROM ${realTable}`).catch(() => ({ rows: [{ cnt: 0 }] })),
          db.query(`SELECT COUNT(*) as cnt FROM ${realTable} WHERE credit_balance_cents > 0`).catch(() => ({ rows: [{ cnt: 0 }] })),
          db.query(`SELECT COUNT(*) as cnt FROM ${realTable} WHERE last_login_at > NOW() - INTERVAL '7 days'`).catch(() => ({ rows: [{ cnt: 0 }] })),
          db.query(`SELECT COALESCE(SUM(used_bytes), 0) as total FROM user_storage_snapshots`).catch(() => ({ rows: [{ total: 0 }] })),
        ]);
        stats.total = parseInt(total.rows[0].cnt, 10);
        stats.paid = parseInt(paid.rows[0].cnt, 10);
        stats.active = parseInt(active.rows[0].cnt, 10);
        stats.storageBytes = parseInt(storage.rows[0].total, 10);
      } catch {}
    } else if (table === 'credit_transactions') {
      try {
        const [topups, usage, coupons] = await Promise.all([
          db.query(`SELECT COUNT(*) as cnt FROM ${realTable} WHERE type = 'topup'`).catch(() => ({ rows: [{ cnt: 0 }] })),
          db.query(`SELECT COUNT(*) as cnt FROM ${realTable} WHERE type = 'usage'`).catch(() => ({ rows: [{ cnt: 0 }] })),
          db.query(`SELECT COUNT(*) as cnt FROM ${realTable} WHERE type = 'coupon'`).catch(() => ({ rows: [{ cnt: 0 }] })),
        ]);
        stats.topups = parseInt(topups.rows[0].cnt, 10);
        stats.usage = parseInt(usage.rows[0].cnt, 10);
        stats.coupons = parseInt(coupons.rows[0].cnt, 10);
      } catch {}
    } else if (table === 'credit_coupons') {
      try {
        const [total, active, expired, redeemed, remainingValue, redeemedValue, perUser] = await Promise.all([
          db.query(`SELECT COUNT(*) as cnt FROM ${realTable}`).catch(() => ({ rows: [{ cnt: 0 }] })),
          db.query(`SELECT COUNT(*) as cnt FROM ${realTable} WHERE active = true AND (expires_at IS NULL OR expires_at > NOW())`).catch(() => ({ rows: [{ cnt: 0 }] })),
          db.query(`SELECT COUNT(*) as cnt FROM ${realTable} WHERE active = true AND expires_at <= NOW()`).catch(() => ({ rows: [{ cnt: 0 }] })),
          db.query(`SELECT COUNT(*) as cnt FROM ${realTable} WHERE used_count > 0`).catch(() => ({ rows: [{ cnt: 0 }] })),
          db.query(`SELECT COALESCE(SUM(amount_cents * (max_uses - used_count)), 0) as total FROM ${realTable} WHERE active = true`).catch(() => ({ rows: [{ total: 0 }] })),
          db.query(`SELECT COALESCE(SUM(amount_cents * used_count), 0) as total FROM ${realTable}`).catch(() => ({ rows: [{ total: 0 }] })),
          db.query(`SELECT user_id, COUNT(*) as cnt FROM ${realTable} WHERE user_id IS NOT NULL GROUP BY user_id ORDER BY cnt DESC LIMIT 10`).catch(() => ({ rows: [] })),
        ]);
        stats.total = parseInt(total.rows[0].cnt, 10);
        stats.active = parseInt(active.rows[0].cnt, 10);
        stats.expired = parseInt(expired.rows[0].cnt, 10);
        stats.redeemed = parseInt(redeemed.rows[0].cnt, 10);
        stats.remainingValueCents = parseInt(remainingValue.rows[0].total, 10);
        stats.redeemedValueCents = parseInt(redeemedValue.rows[0].total, 10);
        stats.topUsers = perUser.rows;
      } catch {}
    }

    res.json(stats);
  } catch (e) {
    // Table likely doesn't exist — return zeros
    if (e.code === '42P01') return res.json({ total: 0 });
    res.json({ total: 0 });
  }
});

// ─── Column introspection cache (validates writable columns per table) ───────
const _colCache = {};
async function getTableColumns(realTable) {
  if (_colCache[realTable] && Date.now() - _colCache[realTable].at < 5 * 60 * 1000) {
    return _colCache[realTable].cols;
  }
  const r = await db.query(
    `SELECT column_name, data_type, is_identity, column_default
     FROM information_schema.columns WHERE table_name = $1 AND table_schema = 'public'`,
    [realTable]
  );
  const cols = {};
  for (const row of r.rows) {
    cols[row.column_name] = {
      type: row.data_type,
      isIdentity: row.is_identity === 'YES',
      hasDefault: row.column_default != null,
    };
  }
  _colCache[realTable] = { at: Date.now(), cols };
  return cols;
}

// Sanitize a write body: keep only real columns, drop id/generated/sensitive,
// and coerce obvious types so Postgres doesn't reject strings for numeric cols.
const SENSITIVE_WRITE_FIELDS = new Set([
  'password_hash', 'two_factor_secret', 'two_factor_temp_secret', 'two_factor_backup_codes',
  'email_verification_code', 'password_reset_code', 'pending_email_code',
]);
async function sanitizeWriteBody(realTable, body, { isCreate = false } = {}) {
  const cols = await getTableColumns(realTable);
  const out = {};
  for (const [k, vRaw] of Object.entries(body || {})) {
    if (!cols[k]) continue;                         // not a real column — skip
    if (k === 'id' && !isCreate) continue;          // never update PK
    if (cols[k].isIdentity) continue;               // never write identity cols
    if (SENSITIVE_WRITE_FIELDS.has(k)) continue;    // never write secrets from console
    let v = vRaw;
    const t = cols[k].type;
    if (v === '' && (t.includes('int') || t.includes('numeric') || t.includes('double') || t.includes('real'))) v = null;
    if (v != null && (t.includes('int')) && typeof v === 'string' && v.trim() !== '' && !isNaN(Number(v))) v = Number(v);
    if (v != null && (t.includes('numeric') || t.includes('double') || t.includes('real')) && typeof v === 'string' && v.trim() !== '' && !isNaN(Number(v))) v = Number(v);
    if (v != null && t === 'boolean' && typeof v === 'string') v = v === 'true' || v === '1';
    if (v != null && (t === 'json' || t === 'jsonb') && typeof v === 'string') {
      try { v = JSON.parse(v); } catch { /* leave as-is */ }
    }
    out[k] = v;
  }
  return out;
}

// ─── GET /api/admin/collections/:table/:id — single record ───────────────────
router.get('/collections/:table/:id', requireAdmin, scopeGuard, async (req, res) => {
  const { table, id } = req.params;
  const realTable = COLLECTION_TABLE_MAP[table];
  if (!realTable) return res.status(404).json({ error: 'Collection not found' });
  try {
    const r = await db.query(`SELECT * FROM ${realTable} WHERE id::text = $1 LIMIT 1`, [id]);
    if (!r.rows[0]) return res.status(404).json({ error: 'Record not found' });
    // Strip sensitive fields for the users table
    const row = { ...r.rows[0] };
    if (realTable === 'users') for (const f of SENSITIVE_WRITE_FIELDS) delete row[f];
    res.json({ data: row });
  } catch (e) {
    if (e.code === '42P01' || e.code === '42703') return res.status(404).json({ error: 'Record not found' });
    sendError(res, e, 'adminRoutes');
  }
});

router.get('/collections/:table', requireAdmin, scopeGuard, async (req, res) => {
  const { table } = req.params;
  const { page = 1, limit = 100, search = '' } = req.query;
  const realTable = COLLECTION_TABLE_MAP[table];

  // Discontinued collections
  if (['workflow_runs', 'integration_providers', 'user_integrations'].includes(table)) {
    return res.json({ data: [], total: 0 });
  }

  if (!realTable) {
    return res.json({ data: [], total: 0 });
  }

  try {
    const offset = (parseInt(page) - 1) * parseInt(limit);
    // Some tables use a different timestamp column — fall back to no ordering if needed.
    const orderCol = { github_connections: 'connected_at', blog_posts: 'date_updated', service_usage: 'date' }[realTable] || 'created_at';
    const [data, count] = await Promise.all([
      db.query(`SELECT * FROM ${realTable} ORDER BY ${orderCol} DESC NULLS LAST LIMIT $1 OFFSET $2`, [parseInt(limit), offset]),
      db.query(`SELECT COUNT(*) as total FROM ${realTable}`),
    ]);
    res.json({ data: data.rows, total: parseInt(count.rows[0].total, 10) });
  } catch (e) {
    if (e.code === '42P01') return res.json({ data: [], total: 0 });
    res.json({ data: [], total: 0 });
  }
});

// ─── POST /api/admin/collections/:table — create record ──────────────────────
router.post('/collections/:table', requireAdmin, scopeGuard, async (req, res) => {
  const { table } = req.params;
  const realTable = COLLECTION_TABLE_MAP[table];
  if (!realTable) return res.status(404).json({ error: 'Not found' });
  const body = req.body;
  if (!body || typeof body !== 'object') return res.status(400).json({ error: 'JSON body required' });
  try {
    const clean = await sanitizeWriteBody(realTable, body, { isCreate: true });
    const cols = Object.keys(clean);
    if (cols.length === 0) return res.status(400).json({ error: 'No valid columns to insert' });
    const vals = Object.values(clean);
    const placeholders = cols.map((_, i) => `$${i + 1}`).join(', ');
    const r = await db.query(
      `INSERT INTO ${realTable} (${cols.join(', ')}) VALUES (${placeholders}) RETURNING *`,
      vals
    );
    try {
      require('../services/insightsService').logAudit({
        actor: req.user?.email || req.user?.sub, action: 'create',
        targetTable: realTable, targetId: r.rows[0]?.id,
        userKey: body.user_id != null ? String(body.user_id) : null,
        detail: { fields: cols }, ip: req.ip,
      });
    } catch {}
    res.status(201).json(r.rows[0]);
  } catch (e) {
    if (e.code === '23505') return res.status(409).json({ error: 'Duplicate entry', detail: e.detail });
    sendError(res, e, 'adminRoutes');
  }
});

// ─── PUT /api/admin/collections/:table/:id — update record ───────────────────
router.put('/collections/:table/:id', requireAdmin, scopeGuard, async (req, res) => {
  const { table, id } = req.params;
  const realTable = COLLECTION_TABLE_MAP[table];
  if (!realTable) return res.status(404).json({ error: 'Not found' });
  const body = req.body;
  if (!body || typeof body !== 'object' || Object.keys(body).length === 0) return res.status(400).json({ error: 'JSON body required' });
  try {
    const clean = await sanitizeWriteBody(realTable, body, { isCreate: false });
    const cols = Object.keys(clean);
    if (cols.length === 0) return res.status(400).json({ error: 'No valid/editable columns in body' });
    const vals = Object.values(clean);
    const sets = cols.map((c, i) => `${c} = $${i + 1}`).join(', ');
    // Only append updated_at if the table actually has that column (many don't).
    const tableCols = await getTableColumns(realTable);
    const updatedClause = tableCols['updated_at'] ? ', updated_at = NOW()' : '';
    const r = await db.query(
      `UPDATE ${realTable} SET ${sets}${updatedClause} WHERE id::text = $${cols.length + 1} RETURNING *`,
      [...vals, id]
    );
    if (!r.rows[0]) return res.status(404).json({ error: 'Record not found' });
    // Strip sensitive fields from the response for users
    const out = { ...r.rows[0] };
    if (realTable === 'users') for (const f of SENSITIVE_WRITE_FIELDS) delete out[f];
    // Audit (D1, best-effort)
    try {
      require('../services/insightsService').logAudit({
        actor: req.user?.email || req.user?.sub, action: 'update',
        targetTable: realTable, targetId: id,
        userKey: body.user_id != null ? String(body.user_id) : null,
        detail: { fields: cols }, ip: req.ip,
      });
    } catch {}
    res.json(out);
  } catch (e) {
    sendError(res, e, 'adminRoutes');
  }
});

// ─── DELETE /api/admin/collections/:table/:id — delete record ────────────────
router.delete('/collections/:table/:id', requireAdmin, scopeGuard, async (req, res) => {
  const { table, id } = req.params;
  const realTable = COLLECTION_TABLE_MAP[table];
  if (!realTable) return res.status(404).json({ error: 'Not found' });
  // Protect sensitive tables from deletion via CMS
  const readOnly = ['users', 'credit_transactions', 'function_invocations', 'service_usage', 'user_functions', 'user_sites', 'ai_projects', 'do_databases'];
  if (readOnly.includes(realTable)) return res.status(403).json({ error: 'This collection is read-only from CMS' });
  try {
    await db.query(`DELETE FROM ${realTable} WHERE id::text = $1`, [id]);
    try {
      require('../services/insightsService').logAudit({
        actor: req.user?.email || req.user?.sub, action: 'delete',
        targetTable: realTable, targetId: id, ip: req.ip,
      });
    } catch {}
    res.json({ deleted: true });
  } catch (e) {
    sendError(res, e, 'adminRoutes');
  }
});

// ─── Newsletter Stats (CMS dashboard widget) ─────────────────────────────────
router.get('/newsletter/subscribers/stats', requireAdmin, async (req, res) => {
  try {
    const result = await db.query(`SELECT COUNT(*) as total FROM newsletter_subscribers`);
    res.json({ total: parseInt(result.rows[0]?.total || '0', 10) });
  } catch (e) {
    if (e.code === '42P01') return res.json({ total: 0 });
    res.json({ total: 0 });
  }
});

// ─── Coupon Stats ────────────────────────────────────────────────────────────
router.get('/coupons/stats', requireAdmin, async (req, res) => {
  try {
    const [total, active, expired, redeemed, remainingValue, redeemedValue] = await Promise.all([
      db.query(`SELECT COUNT(*) as cnt FROM credit_coupons`),
      db.query(`SELECT COUNT(*) as cnt FROM credit_coupons WHERE active = true AND (expires_at IS NULL OR expires_at > NOW())`),
      db.query(`SELECT COUNT(*) as cnt FROM credit_coupons WHERE active = true AND expires_at <= NOW()`),
      db.query(`SELECT COUNT(*) as cnt FROM credit_coupons WHERE used_count > 0`),
      db.query(`SELECT SUM(amount_cents * (max_uses - used_count)) as total FROM credit_coupons WHERE amount_cents > 0 AND max_uses > used_count`),
      db.query(`SELECT SUM(amount_cents * used_count) as total FROM credit_coupons WHERE used_count > 0`),
    ]);
    res.json({
      total: parseInt(total.rows[0].cnt, 10),
      active: parseInt(active.rows[0].cnt, 10),
      expired: parseInt(expired.rows[0].cnt, 10),
      redeemed: parseInt(redeemed.rows[0].cnt, 10),
      remainingValueCents: parseInt(remainingValue.rows[0].total || '0', 10),
      redeemedValueCents: parseInt(redeemedValue.rows[0].total || '0', 10),
    });
  } catch (e) {
    sendError(res, e, 'adminRoutes');
  }
});


// ─── Newsletter Endpoints ────────────────────────────────────────────────────
router.get('/newsletter/campaigns', requireAdmin, async (req, res) => {
  try {
    const result = await db.query(`SELECT * FROM newsletter_campaigns ORDER BY created_at DESC LIMIT 50`);
    res.json({ data: result.rows, total: result.rows.length });
  } catch (e) {
    if (e.code === '42P01') return res.json({ data: [], total: 0 });
    sendError(res, e, 'admin.newsletter');
  }
});

router.post('/newsletter/campaigns', requireAdmin, async (req, res) => {
  try {
    const { name, subject, html, segment } = req.body;
    const result = await db.query(
      `INSERT INTO newsletter_campaigns (name, subject, html, segment, status) VALUES ($1,$2,$3,$4,'draft') RETURNING *`,
      [name, subject, html || '', segment || 'all']
    );
    res.status(201).json({ data: result.rows[0] });
  } catch (e) {
    if (e.code === '42P01') return res.status(500).json({ error: 'Table newsletter_campaigns does not exist', code: e.code });
    sendError(res, e, 'adminRoutes');
  }
});

router.post('/newsletter/campaigns/:id/send', requireAdmin, async (req, res) => {
  try {
    await db.query(`UPDATE newsletter_campaigns SET status='sent', sent_at=NOW() WHERE id=$1`, [req.params.id]);
    res.json({ sent: true });
  } catch (e) {
    sendError(res, e, 'adminRoutes');
  }
});

router.get('/newsletter/stats', requireAdmin, async (req, res) => {
  try {
    const [subs, camps] = await Promise.all([
      db.query(`SELECT COUNT(*) as total FROM newsletter_subscribers`).catch(() => ({ rows: [{ total: 0 }] })),
      db.query(`SELECT COUNT(*) as total FROM newsletter_campaigns`).catch(() => ({ rows: [{ total: 0 }] })),
    ]);
    res.json({ subscribers: parseInt(subs.rows[0].total, 10), campaigns: parseInt(camps.rows[0].total, 10) });
  } catch (e) {
    res.json({ subscribers: 0, campaigns: 0 });
  }
});

router.get('/newsletter/subscribers', requireAdmin, async (req, res) => {
  try {
    const { page = 1, limit = 50, search } = req.query;
    const offset = (parseInt(page) - 1) * parseInt(limit);
    let query = `SELECT * FROM newsletter_subscribers ORDER BY created_at DESC LIMIT $1 OFFSET $2`;
    const params = [parseInt(limit), offset];
    if (search) {
      query = `SELECT * FROM newsletter_subscribers WHERE email ILIKE $3 ORDER BY created_at DESC LIMIT $1 OFFSET $2`;
      params.push(`%${search}%`);
    }
    const [data, count] = await Promise.all([
      db.query(query, params),
      db.query(`SELECT COUNT(*) as total FROM newsletter_subscribers`),
    ]);
    res.json({ data: data.rows, total: parseInt(count.rows[0].total, 10) });
  } catch (e) {
    if (e.code === '42P01') return res.json({ data: [], total: 0 });
    sendError(res, e, 'adminRoutes');
  }
});

router.get('/newsletter/templates', requireAdmin, async (req, res) => {
  try {
    const result = await db.query(`SELECT * FROM newsletter_templates ORDER BY created_at DESC`);
    res.json({ data: result.rows });
  } catch (e) {
    if (e.code === '42P01') return res.json({ data: [] });
    sendError(res, e, 'adminRoutes');
  }
});

router.post('/newsletter/templates', requireAdmin, async (req, res) => {
  try {
    const { name, html } = req.body;
    const result = await db.query(
      `INSERT INTO newsletter_templates (name, html) VALUES ($1, $2) RETURNING *`,
      [name, html]
    );
    res.status(201).json({ data: result.rows[0] });
  } catch (e) {
    if (e.code === '42P01') return res.status(500).json({ error: 'Table newsletter_templates does not exist', code: e.code });
    sendError(res, e, 'adminRoutes');
  }
});

// ─── Analytics Endpoints ─────────────────────────────────────────────────────
router.get('/analytics/compute', requireAdmin, async (req, res) => {
  try {
    const result = await db.query(`
      SELECT DATE(date) as day, SUM(amount) as total
      FROM service_usage WHERE meter='compute' AND date >= NOW() - INTERVAL '30 days'
      GROUP BY DATE(date) ORDER BY day
    `);
    res.json({ chart: result.rows, total: result.rows.reduce((s, r) => s + parseFloat(r.total || 0), 0) });
  } catch (e) {
    if (e.code === '42P01') return res.json({ chart: [], total: 0 });
    sendError(res, e, 'adminRoutes');
  }
});

router.get('/analytics/errors', requireAdmin, async (req, res) => {
  try {
    const result = await db.query(`
      SELECT DATE(created_at) as day, COUNT(*) as total
      FROM function_invocations WHERE status='error' AND created_at >= NOW() - INTERVAL '30 days'
      GROUP BY DATE(created_at) ORDER BY day
    `);
    res.json({ chart: result.rows, total: result.rows.reduce((s, r) => s + parseInt(r.total || 0), 0) });
  } catch (e) {
    if (e.code === '42P01') return res.json({ chart: [], total: 0 });
    sendError(res, e, 'adminRoutes');
  }
});

router.get('/analytics/revenue', requireAdmin, async (req, res) => {
  try {
    const result = await db.query(`
      SELECT DATE(created_at) as day, SUM(amount_cents) as total_cents
      FROM credit_transactions WHERE type='topup' AND created_at >= NOW() - INTERVAL '30 days'
      GROUP BY DATE(created_at) ORDER BY day
    `);
    res.json({ chart: result.rows.map(r => ({ day: r.day, amount: parseFloat(r.total_cents || 0) / 100 })), total: result.rows.reduce((s, r) => s + parseFloat(r.total_cents || 0), 0) / 100 });
  } catch (e) {
    if (e.code === '42P01') return res.json({ chart: [], total: 0 });
    sendError(res, e, 'adminRoutes');
  }
});

// ─── AI Hosting Insights (CMS analytics) ─────────────────────────────────────
// Built from the Postgres hosting_* tables (in-repo, testable) — richer than the
// generic AE deploy stream. Surfaces fleet capacity/packing, apps by status,
// hosting MRR + estimated cost/margin, deploys over time, and top frameworks.
// Only aggregates data we already store; no new data capture.
router.get('/hosting/insights', requireAdmin, async (req, res) => {
  const days = Math.min(parseInt(req.query.days || '30', 10), 365);
  // Pricing constants (mirror creditService METER_RATES / plans.js). 1 credit = $0.01.
  const APP_PRICE_CENTS = 150;        // charge per running 256MB app-month
  const MARGIN_MULTIPLIER = 5;        // price = cost × 5 → 80% margin
  const APP_COST_CENTS = Math.round(APP_PRICE_CENTS / MARGIN_MULTIPLIER); // ~30¢ real cost
  const q = (sql, params = []) => db.query(sql, params).catch((e) => {
    if (e.code === '42P01') return { rows: [] }; // hosting not migrated → empty
    throw e;
  });
  try {
    const [nodes, appsByStatus, appsByFw, deploys, ramRunning] = await Promise.all([
      q(`SELECT COALESCE(SUM(ram_total_mb),0) total, COALESCE(SUM(ram_committed_mb),0) committed,
                COUNT(*) FILTER (WHERE status='active') active_nodes,
                COUNT(*) FILTER (WHERE status='full') full_nodes,
                COUNT(*) total_nodes
         FROM hosting_nodes`),
      q(`SELECT status, COUNT(*) c FROM hosting_apps WHERE status!='deleted' GROUP BY status`),
      q(`SELECT COALESCE(NULLIF(framework,''),'unknown') framework, COUNT(*) c
         FROM hosting_apps WHERE status!='deleted' GROUP BY framework ORDER BY c DESC LIMIT 8`),
      q(`SELECT DATE(created_at) AS d,
                COUNT(*) c,
                COUNT(*) FILTER (WHERE status='failed') failed
         FROM hosting_deployments WHERE created_at >= NOW() - ($1::int * INTERVAL '1 day')
         GROUP BY DATE(created_at) ORDER BY d`, [days]),
      q(`SELECT COALESCE(SUM(ram_limit_mb),0) ram FROM hosting_apps WHERE status='running'`),
    ]);

    const ramTotal = parseInt(nodes.rows[0]?.total || 0, 10);
    const ramCommitted = parseInt(nodes.rows[0]?.committed || 0, 10);
    const statusMap = {};
    for (const r of appsByStatus.rows) statusMap[r.status] = parseInt(r.c, 10);
    const running = statusMap.running || 0;
    const totalApps = Object.values(statusMap).reduce((s, n) => s + n, 0);

    // Hosting economics (running apps drive the recurring charge).
    const mrrCents = running * APP_PRICE_CENTS;
    const costCents = running * APP_COST_CENTS;
    const profitCents = mrrCents - costCents;

    res.json({
      fleet: {
        ram_total_mb: ramTotal,
        ram_committed_mb: ramCommitted,
        packing_pct: ramTotal ? Math.round((ramCommitted / ramTotal) * 100) : 0,
        active_nodes: parseInt(nodes.rows[0]?.active_nodes || 0, 10),
        full_nodes: parseInt(nodes.rows[0]?.full_nodes || 0, 10),
        total_nodes: parseInt(nodes.rows[0]?.total_nodes || 0, 10),
      },
      apps: { total: totalApps, by_status: statusMap, running_ram_mb: parseInt(ramRunning.rows[0]?.ram || 0, 10) },
      economics: {
        mrr_usd: (mrrCents / 100).toFixed(2),
        cost_usd: (costCents / 100).toFixed(2),
        profit_usd: (profitCents / 100).toFixed(2),
        margin_pct: mrrCents ? Math.round((profitCents / mrrCents) * 100) : 0,
      },
      frameworks: appsByFw.rows.map((r) => ({ framework: r.framework, count: parseInt(r.c, 10) })),
      deploys: deploys.rows.map((r) => ({ day: r.d, count: parseInt(r.c, 10), failed: parseInt(r.failed, 10) })),
    });
  } catch (e) {
    if (e.code === '42P01') return res.json({ fleet: {}, apps: { total: 0, by_status: {} }, economics: {}, frameworks: [], deploys: [] });
    sendError(res, e, 'adminRoutes');
  }
});

// ─── DevOps Endpoints ────────────────────────────────────────────────────────
router.get('/devops/metrics', requireAdmin, async (req, res) => {
  try {
    const [users, functions, sites, invocations] = await Promise.all([
      db.query(`SELECT COUNT(*) as cnt FROM users`).catch(() => ({ rows: [{ cnt: 0 }] })),
      db.query(`SELECT COUNT(*) as cnt FROM user_functions`).catch(() => ({ rows: [{ cnt: 0 }] })),
      db.query(`SELECT COUNT(*) as cnt FROM user_sites`).catch(() => ({ rows: [{ cnt: 0 }] })),
      db.query(`SELECT COUNT(*) as cnt FROM function_invocations WHERE created_at >= NOW() - INTERVAL '24 hours'`).catch(() => ({ rows: [{ cnt: 0 }] })),
    ]);
    res.json({
      total_users: parseInt(users.rows[0].cnt),
      total_functions: parseInt(functions.rows[0].cnt),
      total_sites: parseInt(sites.rows[0].cnt),
      invocations_24h: parseInt(invocations.rows[0].cnt),
    });
  } catch (e) {
    res.json({ total_users: 0, total_functions: 0, total_sites: 0, invocations_24h: 0 });
  }
});

router.get('/devops/lambda-regions', requireAdmin, (req, res) => {
  res.json({ regions: [
    { id: 'us-east-1', name: 'US East (N. Virginia)', functions: 0, status: 'active' },
  ]});
});

// ─── Coupon Management (CMS) ─────────────────────────────────────────────────
router.post('/coupons/generate', requireAdmin, async (req, res) => {
  const { amount_usd, max_uses = 1, expires_days, prefix = 'GENOFX', count = 1, user_id } = req.body;
  if (!amount_usd) return res.status(400).json({ error: 'amount_usd required' });

  const amountCents = Math.round(amount_usd * 100);
  const expiresAt = expires_days ? new Date(Date.now() + expires_days * 86400000).toISOString() : null;
  const generated = [];

  try {
    // Ensure table exists
    await db.query(`
      CREATE TABLE IF NOT EXISTS credit_coupons (
        id SERIAL PRIMARY KEY,
        code TEXT UNIQUE NOT NULL,
        amount_cents INT NOT NULL,
        max_uses INT DEFAULT 1,
        used_count INT DEFAULT 0,
        active BOOLEAN DEFAULT true,
        user_id TEXT,
        expires_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);

    for (let i = 0; i < Math.min(count, 100); i++) {
      const code = `${prefix}-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
      await db.query(
        `INSERT INTO credit_coupons (code, amount_cents, max_uses, user_id, expires_at) VALUES ($1, $2, $3, $4, $5)`,
        [code, amountCents, max_uses, user_id || null, expiresAt]
      );
      generated.push({ code, amount_usd, max_uses, expires_at: expiresAt });
    }

    res.json({ generated, count: generated.length });
  } catch (e) {
    sendError(res, e, 'adminRoutes');
  }
});

router.delete('/coupons/:id', requireAdmin, async (req, res) => {
  try {
    await db.query(`UPDATE credit_coupons SET active = false WHERE id = $1`, [req.params.id]);
    res.json({ deactivated: true });
  } catch (e) {
    sendError(res, e, 'adminRoutes');
  }
});

// ─── Media Library (R2-backed, served via public /api/media/file/:key proxy) ─
// Reusable asset store for blog covers, changelog images, docs — pick once, use anywhere.
async function ensureMediaTable() {
  await db.query(`
    CREATE TABLE IF NOT EXISTS cms_media (
      id BIGSERIAL PRIMARY KEY,
      filename TEXT NOT NULL,
      r2_key TEXT NOT NULL UNIQUE,
      url TEXT NOT NULL,
      content_type TEXT,
      size_bytes BIGINT DEFAULT 0,
      uploaded_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);
}

// GET /api/admin/media — list library (newest first)
router.get('/media', requireAdmin, async (req, res) => {
  try {
    await ensureMediaTable();
    const r = await db.query(`SELECT * FROM cms_media ORDER BY uploaded_at DESC LIMIT 500`);
    res.json({ data: r.rows, total: r.rows.length });
  } catch (e) {
    if (e.code === '42P01') return res.json({ data: [], total: 0 });
    sendError(res, e, 'adminRoutes');
  }
});

// POST /api/admin/media — upload one file to R2 + index it
router.post('/media', requireAdmin, mediaUpload.single('file'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'file required (multipart field "file")' });
  const { originalname, mimetype, buffer, size } = req.file;
  const safe = String(originalname || 'file').replace(/[^a-zA-Z0-9._-]+/g, '-').slice(0, 80);
  const key = `${MEDIA_PREFIX}${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}-${safe}`;
  try {
    await storageClient.send(new PutObjectCommand({
      Bucket: BUCKETS.storage, Key: key, Body: buffer, ContentType: mimetype || 'application/octet-stream',
    }));
    // Public URL is the API proxy (no public bucket needed — mirrors avatarProxy).
    const url = `/api/media/file/${encodeURIComponent(key)}`;
    await ensureMediaTable();
    const r = await db.query(
      `INSERT INTO cms_media (filename, r2_key, url, content_type, size_bytes)
       VALUES ($1,$2,$3,$4,$5) RETURNING *`,
      [safe, key, url, mimetype || null, size || 0]
    );
    res.status(201).json({ media: r.rows[0], url });
  } catch (e) {
    res.status(500).json({ error: `Upload failed: ${e.message}` });
  }
});

// DELETE /api/admin/media/:id — remove from R2 + index
router.delete('/media/:id', requireAdmin, async (req, res) => {
  try {
    const r = await db.query(`SELECT r2_key FROM cms_media WHERE id=$1`, [req.params.id]);
    if (!r.rows[0]) return res.status(404).json({ error: 'Not found' });
    await storageClient.send(new DeleteObjectCommand({ Bucket: BUCKETS.storage, Key: r.rows[0].r2_key })).catch(() => {});
    await db.query(`DELETE FROM cms_media WHERE id=$1`, [req.params.id]);
    res.json({ deleted: true });
  } catch (e) {
    sendError(res, e, 'adminRoutes');
  }
});

// ─── Content Endpoints (docs, blog, changelog for CMS editing) ───────────────
router.get('/content/:type', requireAdmin, async (req, res) => {
  const { type } = req.params;
  const { page = 1, limit = 50 } = req.query;
  const offset = (parseInt(page) - 1) * parseInt(limit);
  // Each content table has a different "last modified" column — order by the
  // right one. blog_posts has NO updated_at (it uses date_updated); ordering by
  // updated_at was throwing 42703 and returning 500.
  const tableMap = {
    blog: { table: 'blog_posts', orderBy: 'date_updated' },
    docs: { table: 'cms_docs', orderBy: 'updated_at' },
    changelog: { table: 'changelogs', orderBy: 'updated_at' },
  };
  const cfg = tableMap[type];
  if (!cfg) return res.json({ data: [], total: 0 });
  try {
    const [data, count] = await Promise.all([
      db.query(`SELECT * FROM ${cfg.table} ORDER BY ${cfg.orderBy} DESC NULLS LAST LIMIT $1 OFFSET $2`, [parseInt(limit), offset]),
      db.query(`SELECT COUNT(*) as total FROM ${cfg.table}`),
    ]);
    res.json({ data: data.rows, total: parseInt(count.rows[0].total, 10) });
  } catch (e) {
    if (e.code === '42P01') return res.json({ data: [], total: 0 });
    sendError(res, e, 'admin.table');
  }
});

// ─── Content writer: POST/PUT/DELETE /content/:type ──────────────────────────
// The console's Content collections (Docs/Blog/Changelog) write here, not to
// /collections/:table. Previously only GET existed, so every content create/edit
// 404'd. These mirror the collections write path (scope-guarded, column-sanitized).
const CONTENT_TABLE_MAP = {
  blog: 'blog_posts',
  docs: 'cms_docs',
  changelog: 'changelogs',
};
// scopeGuard keys off req.params.table; for content routes expose the content type as `table`.
function contentScope(req, res, next) {
  req.params.table = req.params.type;
  return scopeGuard(req, res, next);
}

router.post('/content/:type', requireAdmin, contentScope, async (req, res) => {
  const realTable = CONTENT_TABLE_MAP[req.params.type];
  if (!realTable) return res.status(404).json({ error: 'Unknown content type' });
  const body = req.body;
  if (!body || typeof body !== 'object') return res.status(400).json({ error: 'JSON body required' });
  try {
    const clean = await sanitizeWriteBody(realTable, body, { isCreate: true });
    const cols = Object.keys(clean);
    if (cols.length === 0) return res.status(400).json({ error: 'No valid columns to insert' });
    const placeholders = cols.map((_, i) => `$${i + 1}`).join(', ');
    const r = await db.query(
      `INSERT INTO ${realTable} (${cols.join(', ')}) VALUES (${placeholders}) RETURNING *`,
      Object.values(clean)
    );
    try { require('../services/insightsService').logAudit({ actor: req.user?.email || req.user?.sub, action: 'create', targetTable: realTable, targetId: r.rows[0]?.id, detail: { fields: cols }, ip: req.ip }); } catch {}
    res.status(201).json(r.rows[0]);
  } catch (e) {
    if (e.code === '23505') return res.status(409).json({ error: 'Duplicate entry', detail: e.detail });
    sendError(res, e, 'adminRoutes');
  }
});

router.put('/content/:type/:id', requireAdmin, contentScope, async (req, res) => {
  const realTable = CONTENT_TABLE_MAP[req.params.type];
  if (!realTable) return res.status(404).json({ error: 'Unknown content type' });
  const body = req.body;
  if (!body || typeof body !== 'object' || Object.keys(body).length === 0) return res.status(400).json({ error: 'JSON body required' });
  try {
    const clean = await sanitizeWriteBody(realTable, body, { isCreate: false });
    const cols = Object.keys(clean);
    if (cols.length === 0) return res.status(400).json({ error: 'No valid/editable columns in body' });
    const sets = cols.map((c, i) => `${c} = $${i + 1}`).join(', ');
    const tableCols = await getTableColumns(realTable);
    const updatedClause = tableCols['updated_at'] ? ', updated_at = NOW()' : (tableCols['date_updated'] ? ', date_updated = NOW()' : '');
    const r = await db.query(
      `UPDATE ${realTable} SET ${sets}${updatedClause} WHERE id::text = $${cols.length + 1} RETURNING *`,
      [...Object.values(clean), req.params.id]
    );
    if (!r.rows[0]) return res.status(404).json({ error: 'Record not found' });
    try { require('../services/insightsService').logAudit({ actor: req.user?.email || req.user?.sub, action: 'update', targetTable: realTable, targetId: req.params.id, detail: { fields: cols }, ip: req.ip }); } catch {}
    res.json(r.rows[0]);
  } catch (e) {
    sendError(res, e, 'adminRoutes');
  }
});

router.delete('/content/:type/:id', requireAdmin, contentScope, async (req, res) => {
  const realTable = CONTENT_TABLE_MAP[req.params.type];
  if (!realTable) return res.status(404).json({ error: 'Unknown content type' });
  try {
    const r = await db.query(`DELETE FROM ${realTable} WHERE id::text = $1 RETURNING id`, [req.params.id]);
    if (!r.rows[0]) return res.status(404).json({ error: 'Record not found' });
    try { require('../services/insightsService').logAudit({ actor: req.user?.email || req.user?.sub, action: 'delete', targetTable: realTable, targetId: req.params.id, ip: req.ip }); } catch {}
    res.json({ deleted: true });
  } catch (e) {
    sendError(res, e, 'adminRoutes');
  }
});

// ─── Catch-all for any resource not explicitly handled ───────────────────────
// ─── Workers Status (/api/admin/workers/status) ──────────────────────────────
// Reads workers.json manifest + probes each worker's uptime URL + CF API last-modified.
router.get('/workers/status', requireAdmin, async (req, res) => {
  const path = require('path');
  const fs = require('fs');
  const manifestPath = path.join(__dirname, '../worker/workers.json');
  let manifest;
  try { manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')); }
  catch (e) { return res.status(500).json({ error: 'workers.json not found: ' + e.message }); }

  const CF_API = `https://api.cloudflare.com/client/v4/accounts/5b49642f856e69ac463af10e6da43323/workers/scripts`;
  const cfToken = process.env.CF_API_TOKEN;

  // Fetch CF worker list for last-modified dates (cache for this request)
  let cfWorkers = {};
  try {
    const cfRes = await fetch(CF_API, { headers: { Authorization: `Bearer ${cfToken}` }, signal: AbortSignal.timeout(8000) });
    if (cfRes.ok) {
      const d = await cfRes.json();
      cfWorkers = Object.fromEntries((d.result || []).map(w => [w.id, { modified_on: w.modified_on, usage_model: w.usage_model }]));
    }
  } catch {}

  const results = await Promise.allSettled(manifest.workers.map(async w => {
    let uptime = 'unknown', ping_ms = null, probe_status = null;
    if (w.probe_url) {
      const t0 = Date.now();
      try {
        const r = await fetch(w.probe_url, {
          method: w.probe_method || 'GET',
          signal: AbortSignal.timeout(5000),
          headers: w.probe_method === 'POST' ? { 'Content-Type': 'application/json' } : {},
        });
        ping_ms = Date.now() - t0;
        probe_status = r.status;
        // 401/403/404 = worker exists and responds (even if content gated) = UP
        uptime = (r.status < 500) ? 'up' : 'degraded';
      } catch (e) {
        uptime = 'down'; probe_status = 0;
      }
    }
    const cf = cfWorkers[w.name] || {};
    return { ...w, uptime, ping_ms, probe_status, last_modified: cf.modified_on || null };
  }));

  res.json({
    workers: results.map(r => r.status === 'fulfilled' ? r.value : { error: r.reason?.message }),
    total: manifest.workers.length,
    critical: manifest.workers.filter(w => w.critical).length,
  });
});

// ─── Test Environment management ─────────────────────────────────────────────
// GET  /api/admin/test-env/status — isolated SPOT EC2 test environment status
// POST /api/admin/test-env/start  — launch a t4g.small spot instance (isolated)
// POST /api/admin/test-env/stop   — terminate the spot test instance
// NOTE: an earlier version drove a PM2 process on the prod box against the prod DB
// and referenced infra that never existed. This now launches a REAL isolated spot
// instance via the EC2 API — the Worker-hosted console drives it only through here.
router.get('/test-env/status', requireAdmin, async (req, res) => {
  try {
    const s = await require('../services/testEnvService').status();
    res.json(s);
  } catch (e) {
    res.status(500).json({ error: 'The run stopped with an error.', running: false, state: 'error' }); log.error('[admin.run]', { error: e.message });
  }
});

router.post('/test-env/start', requireAdmin, async (req, res) => {
  try {
    const r = await require('../services/testEnvService').start();
    try {
      require('../services/insightsService').logAudit({
        actor: req.user?.email || req.user?.sub, action: 'test_env_start',
        targetTable: 'test_env', targetId: r.instanceId, ip: req.ip,
      });
    } catch {}
    res.json(r);
  } catch (e) {
    sendError(res, e, 'adminRoutes');
  }
});

router.post('/test-env/stop', requireAdmin, async (req, res) => {
  try {
    const r = await require('../services/testEnvService').stop();
    try {
      require('../services/insightsService').logAudit({
        actor: req.user?.email || req.user?.sub, action: 'test_env_stop',
        targetTable: 'test_env', targetId: r.instanceId, ip: req.ip,
      });
    } catch {}
    res.json(r);
  } catch (e) {
    sendError(res, e, 'adminRoutes');
  }
});

// ─── Build Analytics (Fargate Spot runner stats) — MUST be before /:resource catch-alls
router.get('/builds/stats', requireAdmin, async (req, res) => {
  try {
    const days = Math.min(parseInt(req.query.days || '30'), 365);
    const [totals, today, thisWeek, thisMonth] = await Promise.allSettled([
      db.query(`SELECT COUNT(*)::int AS total,COUNT(*) FILTER (WHERE status='success')::int AS success,COUNT(*) FILTER (WHERE status='failed')::int AS failed,COUNT(*) FILTER (WHERE status='interrupted')::int AS interrupted,COUNT(*) FILTER (WHERE status IN ('building','queued'))::int AS in_progress,ROUND(AVG(duration_seconds) FILTER (WHERE status='success'))::int AS avg_duration_s,PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY duration_seconds) FILTER (WHERE status='success') AS p50_s,PERCENTILE_CONT(0.95) WITHIN GROUP (ORDER BY duration_seconds) FILTER (WHERE status='success') AS p95_s,SUM(duration_seconds) FILTER (WHERE status='success') AS total_duration_s,COUNT(*) FILTER (WHERE capacity='spot')::int AS spot_count,COUNT(*) FILTER (WHERE capacity='on-demand')::int AS ondemand_count FROM builds`),
      db.query(`SELECT COUNT(*)::int n FROM builds WHERE created_at >= CURRENT_DATE`),
      db.query(`SELECT COUNT(*)::int n FROM builds WHERE created_at >= date_trunc('week',NOW())`),
      db.query(`SELECT COUNT(*)::int n FROM builds WHERE created_at >= date_trunc('month',NOW())`),
    ]);
    const t = totals.status === 'fulfilled' ? totals.value.rows[0] : {};
    const todayN = today.status === 'fulfilled' ? today.value.rows[0]?.n : 0;
    const weekN  = thisWeek.status === 'fulfilled' ? thisWeek.value.rows[0]?.n : 0;
    const monthN = thisMonth.status === 'fulfilled' ? thisMonth.value.rows[0]?.n : 0;

    const series = await db.query(`SELECT to_char(date_trunc('day',created_at),'Mon DD') AS day,COUNT(*)::int AS total,COUNT(*) FILTER (WHERE status='success')::int AS success,COUNT(*) FILTER (WHERE status='failed')::int AS failed,ROUND(AVG(duration_seconds) FILTER (WHERE status='success'))::int AS avg_s FROM builds WHERE created_at >= NOW()-INTERVAL '${days} days' GROUP BY date_trunc('day',created_at) ORDER BY date_trunc('day',created_at)`).catch(() => ({ rows: [] }));
    const topUsers = await db.query(`SELECT COALESCE(u.email,b.user_id) AS email,u.username,COUNT(b.*)::int AS builds,COUNT(*) FILTER (WHERE b.status='success')::int AS success,ROUND(100.0*COUNT(*) FILTER (WHERE b.status='success')/NULLIF(COUNT(*),0)) AS success_pct,ROUND(AVG(b.duration_seconds) FILTER (WHERE b.status='success'))::int AS avg_s FROM builds b LEFT JOIN users u ON u.cognito_username=b.user_id OR u.id::text=b.user_id WHERE b.created_at>=NOW()-INTERVAL '30 days' GROUP BY COALESCE(u.email,b.user_id),u.username ORDER BY builds DESC LIMIT 10`).catch(() => ({ rows: [] }));
    const recent = await db.query(`SELECT b.id,b.status,b.capacity,b.source,b.git_url,b.branch,b.duration_seconds,b.error,b.created_at,COALESCE(u.email,b.user_id) AS user_email FROM builds b LEFT JOIN users u ON u.cognito_username=b.user_id OR u.id::text=b.user_id ORDER BY b.created_at DESC LIMIT 20`).catch(() => ({ rows: [] }));
    const providers = await db.query(`SELECT source,COUNT(*)::int AS total,COUNT(*) FILTER (WHERE status='success')::int AS success FROM builds GROUP BY source ORDER BY total DESC`).catch(() => ({ rows: [] }));
    const weekly = await db.query(`SELECT CASE WHEN created_at>=date_trunc('week',NOW()) THEN 'this_week' ELSE 'last_week' END AS period,COUNT(*)::int AS total,COUNT(*) FILTER (WHERE status='success')::int AS success FROM builds WHERE created_at>=date_trunc('week',NOW())-INTERVAL '7 days' GROUP BY 1`).catch(() => ({ rows: [] }));
    const weekMap = Object.fromEntries(weekly.rows.map(r => [r.period, r]));

    const spotMins = Math.ceil(((t.spot_count||0)*(t.avg_duration_s||0))/60);
    const odMins   = Math.ceil(((t.ondemand_count||0)*(t.avg_duration_s||0))/60);
    res.json({
      overview: { total:t.total||0, success:t.success||0, failed:t.failed||0, interrupted:t.interrupted||0, in_progress:t.in_progress||0, success_rate:t.total?Math.round((t.success/t.total)*100):0, today:todayN||0, this_week:weekN||0, this_month:monthN||0, avg_duration_s:t.avg_duration_s||0, p50_s:Math.round(t.p50_s||0), p95_s:Math.round(t.p95_s||0), total_build_minutes:Math.ceil((t.total_duration_s||0)/60) },
      capacity: { spot:t.spot_count||0, on_demand:t.ondemand_count||0, spot_pct:t.total?Math.round(((t.spot_count||0)/t.total)*100):0, cost_usd:Number(((spotMins*0.00006)+(odMins*0.00018)).toFixed(4)), saved_usd:Number((odMins*0.00012).toFixed(4)) },
      weekly_comparison: { this_week:weekMap.this_week||{total:0,success:0}, last_week:weekMap.last_week||{total:0,success:0} },
      providers:providers.rows, series:series.rows, top_users:topUsers.rows, recent:recent.rows,
    });
  } catch (e) { sendError(res, e, 'adminRoutes'); }
});

// ─── Infrastructure Monitor ──────────────────────────────────────────────────
router.get('/infrastructure/nodes', requireAdmin, async (req, res) => {
  try {
    const { rows } = await db.query(
      `SELECT id, name, status, coolify_url, ram_total_mb, ram_committed_mb, region, aws_instance_id, created_at
       FROM hosting_nodes ORDER BY created_at DESC`
    );
    res.json({ nodes: rows });
  } catch (e) {
    log.error('[admin] infrastructure/nodes error', { error: e.message });
    sendError(res, e, 'adminRoutes');
  }
});

router.get('/infrastructure/apps', requireAdmin, async (req, res) => {
  try {
    const { rows } = await db.query(
      `SELECT id, name, slug, status, domain, ram_limit_mb, node_id, framework, created_at
       FROM hosting_apps WHERE status != 'deleted' ORDER BY updated_at DESC`
    );
    res.json({ apps: rows });
  } catch (e) {
    log.error('[admin] infrastructure/apps error', { error: e.message });
    sendError(res, e, 'adminRoutes');
  }
});

router.get('/:resource/:sub/:action', requireAdmin, (req, res) => {
  res.json({ data: [], total: 0, _debug: { matched: 'catch-all-3', resource: req.params.resource, sub: req.params.sub, action: req.params.action, path: req.path } });
});

// Fallbacks go LAST so they never shadow a specific route above (they used to, hiding infrastructure/*).
// Returns raw error info so you can see in network tab what's happening
router.get('/:resource', requireAdmin, (req, res) => {
  res.json({ data: [], total: 0, _debug: { matched: 'catch-all-1', resource: req.params.resource, path: req.path } });
});
router.get('/:resource/:sub', requireAdmin, (req, res) => {
  res.json({ data: [], total: 0, _debug: { matched: 'catch-all-2', resource: req.params.resource, sub: req.params.sub, path: req.path } });
});
module.exports = router;
module.exports.COLLECTION_TABLE_MAP = COLLECTION_TABLE_MAP;
module.exports.CONTENT_TABLE_MAP = CONTENT_TABLE_MAP;
