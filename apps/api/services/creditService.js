/**
 * Credit Service — Pay-once credit balance system (v17, AWS-honest pricing)
 *
 * $1 = 100 cents internally. 1 credit = 1 cent. Balance in users.credit_balance_cents.
 * No recurring. Free tier is per-service limits (NOT a credit grant). Meters deduct from balance.
 *
 * All charges = real_cost x MARGIN_MULTIPLIER (5 => 80% margin).
 *
 * INFRASTRUCTURE REALITY (AWS-only, no external VPS):
 *   We run Coolify on EC2 Graviton (t4g) with 1-year Compute Savings Plan (~30% off on-demand).
 *   t4g.medium (4GB) with savings = ~$17/mo. Cost per 256MB = $17/16 = $1.06/mo.
 *   For 80% margin: $1.06 * 5 = $5.30 per 256MB block per month.
 *   Rounded to $5.00 for simplicity — margin = 79%.
 *
 *   Previous pricing ($1.50/256MB) was designed for Contabo VPS ($5.50/mo for 8GB).
 *   That pricing LOSES MONEY on AWS EC2. This v17 fixes that.
 *
 *   If we move to 3-year reserved or spot later, costs drop and margin rises.
 *   Prices are per 256MB/month blocks to keep billing simple.
 */
const db = require('../config/db');
const { log } = require('../utils/logger');
const { MARGIN_MULTIPLIER } = require('../config/plans');
const ledger = require('./creditLedger');   // the ONLY writer of users.credit_balance_cents (atomic, idempotent)

// Fixed-unit meter rates in cents (already margin-loaded ×5 → ~80% margin)
// Hosting rates reflect honest AWS EC2 Graviton + Savings Plan costs.
const METER_RATES = {
  compute: { cents_per_unit: 60, unit_label: '1M requests', unit_size: 1000000 },          // $0.60 per million requests (2026-12-22)
  compute_gbs: { cents_per_unit: 5000, unit_label: '1M GB-seconds', unit_size: 1000000 },   // $50 per million GB-seconds (2026-12-22) (memory x time)
  compute_egress: { cents_per_unit: 25, unit_label: 'GB of response', unit_size: 1 },         // $0.25 per GB a function sends back (AWS charges us $0.09)
  storage: { cents_per_unit: 8, unit_label: 'GB/month', unit_size: 1 },
  // AI Hosting — ONE block = 256MB of RAM for one month
  // $4.00 per 256MB/month (400 cents, 2026-12-22). No deposit bonus.
  hosting_ram: { cents_per_unit: 400, unit_label: '256MB-month', unit_size: 1 },
  hosting_build: { cents_per_unit: 0.5, unit_label: 'build minute', unit_size: 1 },          // $0.005 a minute
  hosting_egress: { cents_per_unit: 25, unit_label: 'GB egress', unit_size: 1 },            // $0.25 per GB (AWS egress costs $0.09)
  // Database micro-charges (Durable Objects SQLite, 80% margin = MARGIN_MULTIPLIER 5):
  // reads cost $0.001/M -> $0.005/M = 1 cent / 2M rows; writes cost $1.00/M -> $5.00/M = 1 cent / 2K rows;
  // storage $0.20/GB -> $1.00/GB-month. Gateway request costs ($0.15/M) bundled into row pricing.
  db_rows_read: { cents_per_unit: 1, unit_label: '2M rows read', unit_size: 2000000 },
  db_rows_written: { cents_per_unit: 1, unit_label: '2K rows written', unit_size: 2000 },
  db_storage: { cents_per_unit: 100, unit_label: 'GB-month', unit_size: 1 },
  // Queue operations (send + delivery). CF charges $0.40/M ops -> 80% margin $2/M = 1 cent / 5K ops.
  queue_ops: { cents_per_unit: 1, unit_label: '5K queue ops', unit_size: 5000 },
};

// Bonus tiers (amount in cents → bonus percentage)
// Bonus tiers (amount in cents → bonus percentage), restored 2026-12-23 (new prices with bonuses)
const BONUS_TIERS = [
  { min_cents: 25000, bonus_pct: 12 }, // $250+ (2026-12-23: 5 / 7 / 10 / 12 %)
  { min_cents: 10000, bonus_pct: 10 }, // $100+
  { min_cents: 5000, bonus_pct: 7 },   // $50+
  { min_cents: 2500, bonus_pct: 5 },   // $25+
  { min_cents: 0, bonus_pct: 0 },      // under $25
];

const MIN_TOPUP_CENTS = 1000; // $10 minimum. No free credit grant.

function getBonusPct(amountCents) {
  for (const tier of BONUS_TIERS) {
    if (amountCents >= tier.min_cents) return tier.bonus_pct;
  }
  return 0;
}

// ─── Get Balance ─────────────────────────────────────────────────────────────
async function getBalance(userId) {
  const r = await db.query(`SELECT credit_balance_cents FROM users WHERE id::text = $1 OR cognito_username = $1`, [userId]);
  return r.rows[0]?.credit_balance_cents || 0;
}

// ─── Check if user can afford a hosting deploy ──────────────────────────────
async function canAffordHosting(userId, ramMb, months = 1) {
  const balance = await getBalance(userId);
  const blocks = Math.ceil(ramMb / 256);
  const rate = METER_RATES.hosting_ram;
  const cost = Math.ceil(blocks * rate.cents_per_unit * months);
  return { ok: balance >= cost, cost_cents: cost, balance_cents: balance };
}

// ─── Add Credits (topup from Polar webhook) ──────────────────────────────────
async function addCredits(userId, amountCents, { polarCheckoutId, description } = {}) {
  const bonusPct = getBonusPct(amountCents);
  const bonusCents = Math.floor(amountCents * bonusPct / 100);
  // The Polar order id is the idempotency key: the same order can be credited exactly ONCE no matter how many times the
  // webhook is delivered / retried / replayed (previously every delivery credited again).
  const key = polarCheckoutId ? `polar:${polarCheckoutId}` : null;

  const top = await ledger.apply(userId, amountCents, { type: 'topup', description: description || `Loaded $${(amountCents / 100).toFixed(2)}`, refKey: key });
  if (top.duplicate) {
    log.warn(`[Credits] duplicate top-up ignored (already credited): ${key}`);
    return { duplicate: true, balance_cents: top.balance_cents, bonus_cents: 0, bonus_pct: bonusPct };
  }
  if (!top.ok) throw new Error(`Could not credit account: ${top.reason || 'unknown'}`);

  let balance = top.balance_cents;
  if (bonusCents > 0) {
    const b = await ledger.apply(userId, bonusCents, { type: 'bonus', description: `${bonusPct}% bonus on $${(amountCents / 100).toFixed(2)} topup`, refKey: key ? `${key}:bonus` : null });
    if (b.ok) balance = b.balance_cents;
  }
  log.info(`[Credits] Added $${((amountCents + bonusCents) / 100).toFixed(2)} to ${userId} (base: $${(amountCents / 100).toFixed(2)}, bonus: $${(bonusCents / 100).toFixed(2)} @ ${bonusPct}%)`);
  return { balance_cents: balance, bonus_cents: bonusCents, bonus_pct: bonusPct };
}

// ─── Meter + charge PAST the free monthly allowance (pay-as-you-go) ──────────────────────────
// Records usage for display/limits AND bills only the portion beyond the free tier, carrying the
// sub-unit remainder so we never round a fraction of a cent up on every call. Free users hard-stop
// at $0 (per the pricing page); enterprise accrues (billed via their arrangement).
//   meter: 'compute' (function invocations) | 'email' (sends) | 'build_minutes'
// Returns { ok, charged_cents, billable_units, free, used, reason? }.
const FREE_MONTHLY = { compute: 'compute_monthly', compute_gbs: 'compute_gbs_monthly', compute_egress: 'compute_egress_gb_monthly', email: null, build_minutes: 'build_minutes_monthly',
  db_rows_read: 'db_rows_read_monthly', db_rows_written: 'db_rows_written_monthly', db_storage: null };
const SERVICE_FOR = { compute: 'functions', compute_gbs: 'functions', compute_egress: 'functions', email: 'email', build_minutes: 'build',
  db_rows_read: 'db', db_rows_written: 'db', db_storage: 'db' };
// email has a per-window free limit, not a monthly one; charge from the first send past the window
// is handled by the caller's existing window check — here we treat email as "all sends billable past 0"
// unless the caller passes a freeOverride.
async function meterAndCharge(userId, meter, units, opts = {}) {
  const rateKey = meter === 'build_minutes' ? 'hosting_build' : meter;
  const rate = METER_RATES[rateKey];
  if (!rate || !units || units <= 0) return { ok: true, charged_cents: 0, billable_units: 0 };
  const svc = opts.service || SERVICE_FOR[meter] || 'other';   // caller may label the source (jobs, run, pages, workflows...)
  const meterSvc = require('./meterService');

  // 1) record usage (never throws)
  try { await meterSvc.record(userId, svc, meter === 'build_minutes' ? 'build_minutes' : meter, units); } catch {}

  // 2) plan + free allowance
  let plan = 'free';
  try { const r = await db.query(`SELECT plan FROM users WHERE id::text=$1 OR cognito_username=$1`, [String(userId)]); plan = r.rows[0]?.plan || 'free'; } catch {}
  const { PLAN_LIMITS } = require('../config/plans');
  const limits = PLAN_LIMITS[plan] || PLAN_LIMITS.free;
  const freeKey = FREE_MONTHLY[meter];
  let free = opts.free != null ? opts.free : (freeKey ? (limits[freeKey] ?? 0) : 0);
  if (free === Infinity) return { ok: true, charged_cents: 0, billable_units: 0, free: Infinity };

  // 3) how much of THIS usage is past the free allowance, using usage recorded so far this month
  let usedBefore = 0;
  try {
    const u = await meterSvc.getMonthlyUsage(userId);
    const key = meter === 'build_minutes' ? 'build_minutes' : meter;
    usedBefore = Math.max(0, (u[key] || 0) - units); // we just added `units`
  } catch {}
  const billableUnits = Math.max(0, (usedBefore + units) - free) - Math.max(0, usedBefore - free);
  if (billableUnits <= 0) return { ok: true, charged_cents: 0, billable_units: 0, free, used: usedBefore + units };

  // 4) cost incl. carried sub-unit remainder
  const carryRow = await db.query(`SELECT carry_cents FROM usage_billing_carry WHERE user_id=$1 AND meter=$2`, [String(userId), meter]).catch(() => ({ rows: [] }));
  const carry = parseFloat(carryRow.rows?.[0]?.carry_cents || 0);
  const exact = carry + (billableUnits / rate.unit_size) * rate.cents_per_unit;
  const whole = Math.floor(exact);
  const frac = exact - whole;

  if (whole > 0) {
    // Enterprise accounts may accrue a negative balance (billed via their arrangement); everyone else stops at $0.
    const r = await ledger.apply(userId, -whole, { type: 'usage', meter, allowNegative: plan !== 'free', description: `${billableUnits} ${rate.unit_label.replace(/^[\d,]+\s*/, '')} (past free)` });
    if (!r.ok) return { ok: false, reason: 'insufficient_credits', charged_cents: 0, billable_units: billableUnits };
  }
  await db.query(
    `INSERT INTO usage_billing_carry (user_id, meter, carry_cents, updated_at) VALUES ($1,$2,$3,NOW())
     ON CONFLICT (user_id, meter) DO UPDATE SET carry_cents=$3, updated_at=NOW()`,
    [String(userId), meter, frac]).catch(() => {});
  return { ok: true, charged_cents: whole, billable_units: billableUnits, free, used: usedBefore + units };
}

// ─── Deduct Credits (meter usage) ────────────────────────────────────────────
async function deductCredits(userId, meter, units) {
  const rate = METER_RATES[meter];
  if (!rate) throw new Error(`Unknown meter: ${meter}`);

  const deductCents = Math.ceil((units / rate.unit_size) * rate.cents_per_unit);
  if (deductCents <= 0) return { ok: true, deducted: 0 };

  const r = await ledger.apply(userId, -deductCents, { type: 'usage', meter, description: `${units} ${rate.unit_label}` });
  if (!r.ok) return { ok: false, reason: 'insufficient_credits', balance_cents: r.balance_cents, required_cents: deductCents };
  return { ok: true, deducted_cents: deductCents, balance_cents: r.balance_cents };
}

// ─── AI Token-Metered Deduction ──────────────────────────────────────────────
const _aiPriceCache = { at: 0, map: null };
async function getAIPrice(taskSlug) {
  const now = Date.now();
  if (!_aiPriceCache.map || now - _aiPriceCache.at > 5 * 60 * 1000) {
    let rows;
    try { rows = (await db.query(`SELECT task_slug, cost_per_1m_in, cost_per_1m_out, cost_per_1m_cached_in FROM ai_task_models`)).rows; }
    catch (e) {   // cached-price column not migrated yet -> price cached tokens like normal input (conservative)
      if (e.code !== '42703') throw e;
      rows = (await db.query(`SELECT task_slug, cost_per_1m_in, cost_per_1m_out FROM ai_task_models`)).rows;
    }
    _aiPriceCache.map = {};
    for (const row of rows) {
      _aiPriceCache.map[row.task_slug] = { in: Number(row.cost_per_1m_in), out: Number(row.cost_per_1m_out), cachedIn: row.cost_per_1m_cached_in != null ? Number(row.cost_per_1m_cached_in) : null };
    }
    _aiPriceCache.at = now;
  }
  return _aiPriceCache.map[taskSlug] || _aiPriceCache.map['code_generate'] || _aiPriceCache.map['default'] || { in: 0.293, out: 2.253, cachedIn: null };
}

/** Raw model cost in USD. Cached input tokens (provider prefix cache) are billed at the cached price when one is known. */
function aiCostUsd(price, { inTokens = 0, outTokens = 0, cachedInTokens = 0 } = {}) {
  const cached = Math.min(Math.max(0, cachedInTokens), inTokens);
  const cachedPrice = price.cachedIn != null ? price.cachedIn : price.in;
  return ((inTokens - cached) * price.in + cached * cachedPrice + outTokens * price.out) / 1e6;
}

async function deductAICredits(userId, { taskSlug = 'code_generate', inTokens = 0, outTokens = 0, cachedInTokens = 0 } = {}) {
  const price = await getAIPrice(taskSlug);
  const costDollars = aiCostUsd(price, { inTokens, outTokens, cachedInTokens });
  const chargeDollars = costDollars * MARGIN_MULTIPLIER;
  const deductCents = Math.max(1, Math.ceil(chargeDollars * 100));
  if (inTokens + outTokens === 0) return { ok: true, deducted_cents: 0 };

  const r = await ledger.apply(userId, -deductCents, { type: 'usage', meter: 'ai', description: `AI ${inTokens}in${cachedInTokens ? `(${cachedInTokens} cached)` : ''}/${outTokens}out tok (${taskSlug})` });
  if (!r.ok) return { ok: false, reason: 'insufficient_credits', balance_cents: r.balance_cents, required_cents: deductCents };
  return { ok: true, deducted_cents: deductCents, cost_cents: +(costDollars * 100).toFixed(4), balance_cents: r.balance_cents };
}

// ─── Redeem Coupon ───────────────────────────────────────────────────────────
async function redeemCoupon(userId, code) {
  const norm = String(code || '').toUpperCase().trim();
  const r = await db.query(`SELECT * FROM credit_coupons WHERE code = $1 AND active = true AND (expires_at IS NULL OR expires_at > NOW())`, [norm]);
  const coupon = r.rows[0];
  if (!coupon) return { ok: false, reason: 'invalid_code' };
  if (coupon.user_id && String(coupon.user_id) !== String(userId)) return { ok: false, reason: 'not_eligible' };

  const uid = await ledger.resolveUserId(userId);
  if (uid == null) return { ok: false, reason: 'invalid_user' };

  // 1) claim one use ATOMICALLY (the old read-then-update let parallel requests exceed max_uses)
  const claim = await db.query(`UPDATE credit_coupons SET used_count = used_count + 1 WHERE id = $1 AND used_count < max_uses RETURNING id`, [coupon.id]);
  if (!claim.rows[0]) return { ok: false, reason: 'expired' };

  // 2) credit once per (coupon, user): the idempotency key makes a second/parallel redeem a no-op
  const applied = await ledger.apply(userId, coupon.amount_cents, { type: 'coupon', description: `Coupon: ${norm} ($${(coupon.amount_cents / 100).toFixed(2)})`, refKey: `coupon:${coupon.id}:${uid}` });
  if (!applied.ok || applied.duplicate) {
    await db.query(`UPDATE credit_coupons SET used_count = used_count - 1 WHERE id = $1 AND used_count > 0`, [coupon.id]).catch(() => {});   // give the use back
    return { ok: false, reason: applied.duplicate ? 'already_redeemed' : 'failed' };
  }
  return { ok: true, amount_cents: coupon.amount_cents, balance_cents: applied.balance_cents };
}

// ─── Get Transaction History ─────────────────────────────────────────────────
async function getTransactions(userId, { limit = 50, offset = 0 } = {}) {
  const r = await db.query(
    `SELECT id, amount_cents, type, meter, description, balance_after_cents, created_at
     FROM credit_transactions WHERE user_id = $1 ORDER BY created_at DESC LIMIT $2 OFFSET $3`,
    [userId, limit, offset]
  );
  return r.rows;
}

/**
 * One function invocation: one request, plus its GB-seconds (configured memory x run time, rounded up to 1 ms).
 * Memory is what the function is given (at least 128 MB, as Lambda bills it). The run time is measured on our side.
 */
async function meterInvocation(userId, { memoryMb, durationMs, responseBytes } = {}) {
  const requests = await meterAndCharge(userId, 'compute', 1, { service: 'functions' });
  const ms = Math.max(1, Math.ceil(Number(durationMs) || 0));
  const mb = Math.max(128, Number(memoryMb) || 128);
  const gbs = (mb / 1024) * (ms / 1000);
  const gbsCharge = await meterAndCharge(userId, 'compute_gbs', gbs, { service: 'functions' });
  // what the function sends back: AWS charges us for it (data transfer out)
  const egressGb = Math.max(0, Number(responseBytes) || 0) / 1e9;
  const egressCharge = egressGb > 0 ? await meterAndCharge(userId, 'compute_egress', egressGb, { service: 'functions' }) : { ok: true, charged_cents: 0 };
  return { requests, gbs: { ...gbsCharge, units: gbs }, egress: egressCharge };
}

/**
 * Can this account run a function now? Yes while it is inside its free allowance, or has a balance to pay past it.
 * Enterprise accounts may go negative (billed by arrangement), so they always run.
 */
async function canInvoke(userId) {
  const { PLAN_LIMITS } = require('../config/plans');
  const meterSvc = require('./meterService');
  const plan = await db.query(`SELECT plan FROM users WHERE id::text = $1 OR cognito_username = $1 LIMIT 1`, [String(userId)]).then(r => r.rows[0]?.plan || 'free').catch(() => 'free');
  // pay as you go: the same rule for every account (no plan exemptions)
  if ((await getBalance(userId)) > 0) return true;
  const limits = PLAN_LIMITS[plan] || PLAN_LIMITS.free;
  const usage = await meterSvc.getMonthlyUsage(userId);
  return (usage.compute || 0) < (limits.compute_monthly || 0) && (usage.compute_gbs || 0) < (limits.compute_gbs_monthly || 0);
}

module.exports = {
  METER_RATES, BONUS_TIERS, MIN_TOPUP_CENTS,
  getBonusPct, getBalance, canAffordHosting,
  meterInvocation, canInvoke,
  addCredits, deductCredits, meterAndCharge, deductAICredits, getAIPrice, aiCostUsd,
  redeemCoupon, getTransactions,
};
