/**
 * Hosting plans: shared (pay per 256 MB block, by the hour) and dedicated (one whole node per app).
 *
 * Margin rule (knowledge/gtm/finance/meter-profitability-2026-12-22.md): profitable = 50% or more.
 * Shared is priced at a 74% margin at full utilisation ($4.00 per block-month against $1.06 cost).
 * Dedicated uses the same 74% margin on the whole node:  price = node cost / 0.26.
 *
 * Node cost: t4g.medium savings plan is $17 per month (4 GB). Other sizes are scaled by the on-demand
 * list-price ratio of the t4g family (small 0.0168, medium 0.0336, large 0.0672, xlarge 0.1344 per hour).
 * The AWS pricing API is denied for our profile, so these are estimates until checked on a bill.
 */
const HOURS_PER_MONTH = 730;
const TARGET_MARGIN = 0.74;

const SHARED_BLOCK_MB = 256;
const SHARED_BLOCK_MONTH_USD = 4.0;

const NODE_MEDIUM_COST_MONTH_USD = 17; // t4g.medium savings plan, 4 GB
const T4G_ONDEMAND_HOURLY = { small: 0.0168, medium: 0.0336, large: 0.0672, xlarge: 0.1344 };

const roundUsd = (n) => Math.round(n * 100) / 100;
const roundHour = (monthUsd) => Math.round((monthUsd / HOURS_PER_MONTH) * 10000) / 10000;

const POOL_BY_SIZE = { small: 'shared-small', medium: 'shared-medium', large: 'shared-large', xlarge: 'dedicated-xl' };

function dedicatedNode(size, ramGb) {
  const costMonth = NODE_MEDIUM_COST_MONTH_USD * (T4G_ONDEMAND_HOURLY[size] / T4G_ONDEMAND_HOURLY.medium);
  const priceMonth = Math.round(costMonth / (1 - TARGET_MARGIN));
  return {
    id: `dedicated-${ramGb}gb`,
    kind: 'dedicated',
    label: `Dedicated ${ramGb} GB`,
    node_size: `t4g.${size}`,
    pool: POOL_BY_SIZE[size],
    ram_mb: ramGb * 1024,
    cost_month_usd: roundUsd(costMonth),
    price_month_usd: priceMonth,
    price_hour_usd: roundHour(priceMonth),
    margin_at_full_use: roundUsd(1 - costMonth / priceMonth),
    available: true, // Docker image apps (see hostingDedicated.js)
  };
}

const SHARED_SIZES_MB = [256, 512, 1024, 2048];

const plans = [
  ...SHARED_SIZES_MB.map((mb) => {
    const blocks = mb / SHARED_BLOCK_MB;
    const priceMonth = roundUsd(blocks * SHARED_BLOCK_MONTH_USD);
    return {
      id: `shared-${mb}mb`,
      kind: 'shared',
      ram_mb: mb,
      price_month_usd: priceMonth,
      price_hour_usd: roundHour(priceMonth),
      available: true,
    };
  }),
  dedicatedNode('small', 2),
  dedicatedNode('medium', 4),
  dedicatedNode('large', 8),
  dedicatedNode('xlarge', 16),
];

const planById = (id) => plans.find((p) => p.id === id && p.kind === 'dedicated') || null;

module.exports = { plans, planById, HOURS_PER_MONTH, TARGET_MARGIN };
