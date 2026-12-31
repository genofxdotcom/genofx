/**
 * GenofX Pricing Model v16 — Credit System (cost-derived, >=80% margin)
 *
 * No subscription. User loads credits (min $10). 1 credit = $0.01. Balance = dollars, never expires.
 * Free limits are PER-SERVICE (not a credit grant). Hard stop when balance hits $0 on paid usage.
 *
 * MARGIN MODEL: every charge = real_cost x MARGIN_MULTIPLIER. With MARGIN_MULTIPLIER = 5,
 * gross margin is locked at 80% regardless of model or usage size:  margin = 1 - cost/(cost*5) = 0.80.
 *
 * AI is TOKEN-METERED: charge = (in_tok * cost_per_1m_in + out_tok * cost_per_1m_out)/1e6 * 5.
 * Per-model input/output prices live in the ai_task_models table (CMS-editable) so cost tracing
 * is exact and margin stays 80% automatically when a model is swapped.
 *
 * METER RATES (per unit) — all >=80% margin. NOTE "credit" = display unit only; 1 credit = $0.01.
 * The balance is real dollars stored as cents (users.credit_balance_cents). "150 credits" = $1.50.
 *   compute:  $0.50 per million requests + $40 per million GB-seconds (cost $0.20 and $16.67 per million)
 *   storage:  $0.08 per GB/month     (cost $0.015, margin 81%)
 *   email:    $0.05 per 100 sends    (cost $0.010, margin 80%)
 *   ai:       token-metered (see above), 80% margin
 *   AI HOSTING (real billing lives in services/creditService.js METER_RATES — v17, AWS-honest):
 *     hosting_ram:    $3.50 per 256MB/month (350 cents)   matches Render at 512MB
 *     hosting_build:  $0.01 per build minute
 *     hosting_egress: $0.20 per GB (AWS egress costs $0.09)
 *     NOTE: an earlier $1.50/256MB was Contabo-era and LOSES money on AWS — do not revert.
 *   Example: 3 always-on 256MB apps = $15/mo. Free tier: 1 app that sleeps on idle (~$0 to us).
 *
 * Real build costs to the user (deepseek-v4-flash, real CF token prices): simple ~4 credits,
 * typical ~9, large multi-service ~18.
 *
 * BONUS TIERS: $25->10%, $50->15%, $100->20%, $250+->25%
 * Polar product: 574722ee-80eb-4e9b-864e-261527dff609 (pay-what-you-want)
 */

// Gross-margin multiplier applied to real cost for ALL metered usage.
// price = cost * MARGIN_MULTIPLIER. 5 => 80% margin. Change in ONE place to reprice everything.
const MARGIN_MULTIPLIER = 5;

const PLAN_LIMITS = {
  free: {
    // ─── Compute ─────────────────────────────────────────
    compute_monthly: 100000,          // requests a month free
    compute_gbs_monthly: 100000,      // GB-seconds a month free (memory x time)
    compute_egress_gb_monthly: 1,     // GB of function responses a month free
    // ─── Storage ─────────────────────────────────────────
    storage_gb: 1,
    storage_bytes: 1 * 1024 * 1024 * 1024,
    storage_overage_enabled: false,
    // ─── Build (Fargate Spot runner) ─────────────────────
    // 100 free build-minutes/month. Overage billed from credits at $0.01/min (hosting_build
    // meter, 80% margin — Fargate Spot cost ~$0.00006/min so margin is far above 80%).
    build_minutes_monthly: 100,
    // ─── Database (Durable Objects SQLite) ───────────────
    // Mirrors Cloudflare's free tier (~50M rows read / 3M rows written per month).
    db_rows_read_monthly: 50_000_000,
    db_rows_written_monthly: 3_000_000,
    // ─── AI ──────────────────────────────────────────────
    // FREE ALLOWANCE: 1 build per rolling 24h and 3 builds per calendar month (UTC). One build = one message to the
    // builder agent. PAST the allowance the account is NOT blocked if it has credits: the build is METERED (tokens x
    // model price x MARGIN_MULTIPLIER, see services/entitlements.js). Free builds cost the platform money, so each one is
    // also capped by steps and by raw model spend (ai_free_build_max_cost_usd) - worst case per free user is
    // 3 x $0.25 = $0.75/month.
    ai_sessions_daily: 1,
    ai_sessions_monthly: 3,
    ai_max_steps_per_session: 22,
    ai_free_build_max_cost_usd: 0.25,
    ai_max_message_length: 2000,
    // ─── Email ───────────────────────────────────────────
    email_window_seconds: 9000,
    // ─── Item Limits ─────────────────────────────────────
    max_functions: 100,
    max_sites: 10,
    // ─── One-time Overage Unlock ─────────────────────────
    // Charged once per item beyond limit
    overage_per_extra_site_cents: 200,      // $2 per extra site
    overage_per_extra_function_cents: 100,  // $1 per extra function
    // ─── Behavior ────────────────────────────────────────
    ads: false,
    overage_enabled: false,
    github_required_for_build: true,
  },
  enterprise: {
    // ─── Compute ─────────────────────────────────────────
    compute_monthly: 100000,          // same allowances as free: one price list
    compute_gbs_monthly: 100000,
    compute_egress_gb_monthly: 1,
    // ─── Storage ─────────────────────────────────────────
    storage_gb: 1,
    storage_bytes: 1 * 1024 * 1024 * 1024,
    storage_overage_enabled: true,
    // ─── Build ───────────────────────────────────────────
    // Same 100 free build-minutes; overage billed from credits (no hard cap for paid).
    build_minutes_monthly: 100,
    // ─── AI ──────────────────────────────────────────────
    // Paid users: unlimited sessions and steps, billed at $0.008/step from credit balance.
    ai_sessions_daily: Infinity,
    ai_sessions_monthly: Infinity,
    ai_max_steps_per_session: Infinity,
    ai_max_message_length: 8000,
    // ─── Email ───────────────────────────────────────────
    // ─── Item Limits ─────────────────────────────────────
    max_functions: Infinity,
    max_sites: Infinity,
    // ─── One-time Overage (same pricing for enterprise) ──
    overage_per_extra_site_cents: 200,
    overage_per_extra_function_cents: 100,
    // ─── Behavior ────────────────────────────────────────
    ads: false,
    overage_enabled: true,
    github_required_for_build: true,
  },
};

/**
 * Meter rates — deducted from credit balance. These ARE the pricing.
 * Fixed-unit meters below; AI is token-metered via ai_task_models prices x MARGIN_MULTIPLIER.
 */
const METER_RATES = {
  compute_per_10k: 0.005,            // $0.50 per million requests = $0.005 per 10K (cost $0.20 per million)
  storage_gb_monthly: 0.08,          // $0.08/GB/month (cost $0.015, 81% margin)
  email_per_100: 0.05,               // $0.05 per 100 sends (cost $0.010, 80% margin)
  // ai: token-metered — no flat rate. charge = tokens x model_price x MARGIN_MULTIPLIER.
};

/**
 * Bonus tiers — extra credits on purchase.
 * Sorted descending by min_cents for matching (first match wins).
 */
const BONUS_TIERS = [
  { min_cents: 25000, percent: 12 },  // $250+ → 12% extra
  { min_cents: 10000, percent: 10 },  // $100+ → 10% extra
  { min_cents: 5000, percent: 7 },    // $50+ → 7% extra
  { min_cents: 2500, percent: 5 },    // $25+ → 5% extra
];

/**
 * Credit system config.
 * No subscription. Pay-once credits. Min $10.
 */
const CREDIT_CONFIG = {
  min_purchase_cents: 1000,           // $10 minimum
  cents_per_credit: 1,                // 1 credit = $0.01 (balance stored in cents)
  polar_product_id: process.env.POLAR_PRODUCT_ID || '574722ee-80eb-4e9b-864e-261527dff609',
  refund_policy: 'none',             // No refunds. Free tier is per-service limits, not credits.
};

/**
 * Service domains.
 */
const SERVICE_DOMAINS = {
  pages: 'genofx.page',              // user sites: {slug}.genofx.page
  pages_preview: 'genofx.page',      // preview: preview--{id}.genofx.page
  functions: 'function.genofx.com',  // endpoints: function.genofx.com/{id}
};

/**
 * Infrastructure config.
 */
const INFRA = {
  // Cloudflare Workers for Platforms (Functions)
  cf_account_id: '5b49642f856e69ac463af10e6da43323',
  cf_dispatch_namespace: 'genofx-functions',

  // R2 (Storage — Pages + Drive + Database + Artifacts)
  r2_bucket: 'genofx-storage',
  r2_endpoint: 'https://5b49642f856e69ac463af10e6da43323.r2.cloudflarestorage.com',

  // GitHub OAuth (Pages repo integration + builds via GH Actions)
  github_client_id: process.env.GITHUB_CLIENT_ID || 'Iv23liSM0y97Z0uvZcA3',
  github_client_secret: process.env.GITHUB_CLIENT_SECRET || '',
};

module.exports = {
  MARGIN_MULTIPLIER,
  PLAN_LIMITS,
  METER_RATES,
  BONUS_TIERS,
  CREDIT_CONFIG,
  SERVICE_DOMAINS,
  INFRA,
};
