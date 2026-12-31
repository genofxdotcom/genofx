/**
 * Business intelligence feed. Pushes daily business figures into PostHog as events (distinct id "business"),
 * so the BI dashboards can query them with SQL next to the product data.
 *
 * Sources:
 *   platform  our ledger (credit_transactions), signups, hosting nodes and apps, customer credit balances
 *   polar     paid orders: gross, refunds, platform fees, per day (the money in)
 *   cloudflare invoices from the billing history (cost)
 *   aws       Cost Explorer, by day and service (cost). Needs ce:GetCostAndUsage; skipped until granted.
 *
 * Idempotent: every event has a fixed uuid from its content, so re-running a sync does not double the figures.
 * Amounts are USD unless stated. Cents are converted to dollars once, here.
 */
const crypto = require('crypto');
const db = require('../config/db');
const { log } = require('../utils/logger');

const POSTHOG_KEY = process.env.POSTHOG_PROJECT_KEY || 'phc_sL9q5MgKKXneCRQ3aMXFdnnXYQFRafyCaTb6f26XgaoU';
const POSTHOG_HOST = process.env.POSTHOG_INGEST_HOST || 'https://eu.i.posthog.com';
const DAYS = 90;
const SYNC_EVERY_MS = 6 * 60 * 60 * 1000;

const uuidOf = (s) => {
  const h = crypto.createHash('md5').update(s).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
};
const dayOf = (d) => new Date(d).toISOString().slice(0, 10);

function event(name, properties, timestamp, keyParts) {
  return {
    event: name,
    distinct_id: 'business',
    timestamp: timestamp || new Date().toISOString(),
    uuid: uuidOf([name, ...(keyParts || []), JSON.stringify(properties)].join('|')),
    properties: { ...properties, $process_person_profile: false },
  };
}

// ── platform (our database) ─────────────────────────────────────────────────────────────────────────
async function platformEvents() {
  const out = [];
  const ledger = await db.query(
    `SELECT to_char(date_trunc('day', created_at), 'YYYY-MM-DD') AS day, type, COALESCE(meter, '') AS meter,
            SUM(amount_cents)::int AS cents, COUNT(*)::int AS n
     FROM credit_transactions WHERE created_at > NOW() - ($1 || ' days')::interval GROUP BY 1,2,3 ORDER BY 1`, [String(DAYS)]);
  for (const r of ledger.rows) {
    out.push(event('bi_ledger_daily', { day: r.day, type: r.type, meter: r.meter, amount_usd: r.cents / 100, transactions: r.n }, `${r.day}T12:00:00Z`, [r.day, r.type, r.meter]));
  }
  try {
    const signups = await db.query(
      `SELECT to_char(date_trunc('day', created_at), 'YYYY-MM-DD') AS day, COUNT(*)::int AS n FROM users WHERE created_at > NOW() - ($1 || ' days')::interval GROUP BY 1`, [String(DAYS)]);
    for (const r of signups.rows) out.push(event('bi_signups_daily', { day: r.day, signups: r.n }, `${r.day}T12:00:00Z`, [r.day]));
    const liability = await db.query(`SELECT COALESCE(SUM(credit_balance_cents),0)::bigint AS cents, COUNT(*) FILTER (WHERE credit_balance_cents > 0)::int AS holders FROM users`);
    out.push(event('bi_customer_balances', { balance_usd: Number(liability.rows[0].cents) / 100, holders: liability.rows[0].holders }, null, [dayOf(Date.now())]));
  } catch (e) { log.warn('[bi] users metrics skipped', { error: e.message }); }
  const apps = await db.query(`SELECT status, COUNT(*)::int AS n, COALESCE(SUM(ram_limit_mb),0)::int AS ram_mb FROM hosting_apps GROUP BY status`);
  for (const r of apps.rows) out.push(event('bi_hosting_apps', { status: r.status, apps: r.n, ram_mb: r.ram_mb }, null, [dayOf(Date.now()), r.status]));
  const nodes = await db.query(`SELECT region, status, COUNT(*)::int AS n, COALESCE(SUM(ram_total_mb),0)::int AS ram_mb FROM hosting_nodes WHERE status <> 'terminated' GROUP BY region, status`);
  for (const r of nodes.rows) out.push(event('bi_hosting_nodes', { region: r.region, status: r.status, nodes: r.n, ram_mb: r.ram_mb }, null, [dayOf(Date.now()), r.region, r.status]));
  return out;
}

// ── polar (money in) ────────────────────────────────────────────────────────────────────────────────
async function polarEvents() {
  const token = process.env.POLAR_API_KEY;
  if (!token) return [];
  const since = Date.now() - DAYS * 86400000;
  const days = new Map();
  for (let page = 1; page <= 50; page++) {
    const r = await fetch(`https://api.polar.sh/v1/orders/?limit=100&page=${page}`, { headers: { Authorization: `Bearer ${token}` } });
    if (!r.ok) throw new Error(`polar orders ${r.status}`);
    const j = await r.json();
    for (const o of j.items || []) {
      if (new Date(o.created_at).getTime() < since) continue;
      const d = dayOf(o.created_at);
      const k = `${d}|${o.currency}|${o.billing_reason || ''}`;
      const cur = days.get(k) || { day: d, currency: o.currency, billing_reason: o.billing_reason || '', orders: 0, paid: 0, gross_cents: 0, refunded_cents: 0, fee_cents: 0 };
      cur.orders++;
      if (o.status === 'paid' || o.paid) { cur.paid++; cur.gross_cents += o.total_amount || 0; cur.fee_cents += o.platform_fee_amount || 0; }
      cur.refunded_cents += o.refunded_amount || 0;
      days.set(k, cur);
    }
    if (!j.items || page >= (j.pagination?.max_page || 1)) break;
  }
  return [...days.values()].map((d) => event('bi_revenue_daily', {
    day: d.day, currency: d.currency, billing_reason: d.billing_reason, orders: d.orders, paid_orders: d.paid,
    gross_usd: d.gross_cents / 100, refunds_usd: d.refunded_cents / 100, platform_fees_usd: d.fee_cents / 100,
  }, `${d.day}T12:00:00Z`, [d.day, d.currency, d.billing_reason]));
}

// ── cloudflare (cost) ───────────────────────────────────────────────────────────────────────────────
async function cloudflareEvents() {
  const token = process.env.CF_API_TOKEN || process.env.CLOUDFLARE_API_TOKEN;
  const acct = process.env.CF_ACCOUNT_ID;
  if (!token || !acct) return [];
  const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${acct}/billing/history?per_page=100`, { headers: { Authorization: `Bearer ${token}` } });
  const j = await r.json();
  if (!j.success) throw new Error(`cloudflare billing ${(j.errors || [])[0]?.message || r.status}`);
  return (j.result || []).map((inv) => event('bi_cost', {
    source: 'cloudflare', kind: inv.type, day: dayOf(inv.occurred_at), amount_usd: (inv.amount_to_pay || 0) / 100,
    currency: inv.currency, status: inv.status, reference: inv.receipt_id || inv.invoice_id,
  }, inv.occurred_at, ['cf', inv.id]));
}

// ── aws (cost) ──────────────────────────────────────────────────────────────────────────────────────
async function awsEvents() {
  const { CostExplorerClient, GetCostAndUsageCommand } = require('@aws-sdk/client-cost-explorer');
  const ce = new CostExplorerClient({ region: 'us-east-1' });
  const end = dayOf(Date.now());
  const start = dayOf(Date.now() - DAYS * 86400000);
  const out = [];
  let token;
  do {
    // Grouped by service and record type, so usage, subscriptions and credits stay separate.
    // A credit line is negative; it is reported as its own kind, never mixed into usage.
    const r = await ce.send(new GetCostAndUsageCommand({
      TimePeriod: { Start: start, End: end }, Granularity: 'DAILY', Metrics: ['UnblendedCost'],
      GroupBy: [{ Type: 'DIMENSION', Key: 'SERVICE' }, { Type: 'DIMENSION', Key: 'RECORD_TYPE' }], NextPageToken: token,
    }));
    for (const period of r.ResultsByTime || []) {
      const day = period.TimePeriod.Start;
      for (const g of period.Groups || []) {
        const amt = Number(g.Metrics?.UnblendedCost?.Amount || 0);
        if (!amt) continue;
        const [service, recordType] = g.Keys;
        const kind = String(recordType || 'usage').toLowerCase();
        out.push(event('bi_cost', { source: 'aws', schema: 'v2', kind, day, service, amount_usd: amt, currency: 'USD' }, `${day}T12:00:00Z`, ['aws', day, service, kind]));
      }
    }
    token = r.NextPageToken;
  } while (token);
  return out;
}

// ── push ────────────────────────────────────────────────────────────────────────────────────────────
async function pushBatch(events) {
  for (let i = 0; i < events.length; i += 200) {
    const batch = events.slice(i, i + 200).map((e) => ({ ...e, properties: { ...e.properties } }));
    const r = await fetch(`${POSTHOG_HOST}/batch/`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ api_key: POSTHOG_KEY, batch }),
    });
    if (!r.ok) throw new Error(`posthog batch ${r.status}`);
  }
}

/** One full sync. Each source is independent: a failing source is reported and the rest still go out. */
async function runSync() {
  const report = { sent: 0, sources: {} };
  const sources = { platform: platformEvents, polar: polarEvents, cloudflare: cloudflareEvents, aws: awsEvents };
  const all = [];
  for (const [name, fn] of Object.entries(sources)) {
    try {
      const evs = await fn();
      report.sources[name] = evs.length;
      all.push(...evs);
    } catch (e) {
      report.sources[name] = `skipped: ${String(e.message).slice(0, 160)}`;
      log.warn('[bi] source skipped', { source: name, error: e.message });
    }
  }
  if (all.length) await pushBatch(all);
  report.sent = all.length;
  log.info('[bi] sync complete', report);
  return report;
}

let timer = null;
function startSync() {
  if (timer) return;
  timer = setInterval(() => runSync().catch((e) => log.error('[bi] sync failed', { error: e.message })), SYNC_EVERY_MS);
  timer.unref && timer.unref();
  const first = setTimeout(() => runSync().catch(() => {}), 120 * 1000);
  first.unref && first.unref();
}

module.exports = { runSync, startSync, platformEvents, polarEvents, cloudflareEvents, awsEvents };
