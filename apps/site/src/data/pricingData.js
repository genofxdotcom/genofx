/**
 * CANONICAL PRICING DATA — single source of truth for BOTH /pricing (React page)
 * and /pricing.txt (static file, generated at build time).
 *
 * Edit THIS file only. `npm run build` (via prebuild) runs
 * scripts/generate-pricing-txt.mjs which regenerates public/pricing.txt from here,
 * and Pricing.tsx imports these same values — so updating one updates both.
 *
 * Mirror of backend authority:
 *   free item limits + unlock prices → backend/services/itemLimitService.js (DEFAULTS/PRICES)
 *   meter rates                      → backend/config/plans.js (METER_RATES + hosting)
 *   bonus tiers                      → backend/config/plans.js (BONUS_TIERS)
 *
 * Plain ESM .js so both Vite (import) and the Node build script (dynamic import) consume it natively.
 */

export const PRICING_VERSION = 'v19';
export const PRICING_UPDATED = '2026-11-03';

export const CREDIT = { centsPerCredit: 1, minPurchaseUsd: 10 };

export const BONUS_TIERS = [
  { amount: '$25+', pct: '+5%', result: 'You get $26.25' },
  { amount: '$50+', pct: '+7%', result: 'You get $53.50' },
  { amount: '$100+', pct: '+10%', result: 'You get $110' },
  { amount: '$250+', pct: '+12%', result: 'You get $280' },
];

// free: -1 = unlimited
export const ITEM_LIMITS = [
  { key: 'pages',       label: 'Pages sites',          free: 10, extra: '$1.00 each' },
  { key: 'functions',   label: 'Functions',            free: 100, extra: '$0.50 each' },
  { key: 'databases',   label: 'Databases (SQLite)',  free: -1, extra: '— (unlimited, metered by rows read/written)' },
  { key: 'ai_projects', label: 'AI Projects',          free: -1, extra: '— (conversations, unlimited)' },
];

export const METER_RATES = [
  { key: 'hosting_app',    label: 'Hosting',            rate: '$4.00 / 256MB per month', note: 'per running app block' },
  { key: 'hosting_ram',    label: 'Hosting RAM add-on', rate: '$4.00 / extra 256MB per month', note: '' },
  { key: 'hosting_build',  label: 'Hosting build',      rate: '$0.005 / build minute',   note: '100 minutes a month free' },
  { key: 'hosting_egress', label: 'Hosting egress',        rate: '$0.25 / GB out',          note: 'Traffic leaving your hosted apps' },
    { key: 'storage',        label: 'Storage',               rate: '$0.08 / GB per month',    note: 'Above free 1GB' },
  { key: 'compute',        label: 'Functions: requests',   rate: '$0.60 / 1M requests',     note: '100K requests a month free' },
  { key: 'compute_gbs',    label: 'Functions: GB-seconds', rate: '$50 / 1M GB-seconds',    note: 'Memory x run time. 100K GB-seconds a month free. A 128 MB function running 3 s uses 0.375 GB-s' },
  { key: 'compute_egress', label: 'Functions: response egress', rate: '$0.25 / GB sent back', note: '1 GB a month free' },
  { key: 'db_rows_read',   label: 'Database rows read',    rate: '$0.01 / 2M rows read',     note: 'Real SQLite. 50M rows/mo free' },
  { key: 'db_rows_written',label: 'Database rows written', rate: '$0.01 / 2K rows written',  note: '3M rows/mo free' },
  { key: 'db_storage',    label: 'Database storage',      rate: '$1.00 / GB-month',         note: 'First 5GB free' },
{ key: 'queue_ops',      label: 'Queue operations',      rate: '$0.01 / 5K queue ops',    note: 'Send + delivery. 1 consumer invocation per batch is billed as compute' },
];

export const FREE_TIER = [
  '1 hosted app (256MB, sleeps when idle)',
  'Up to 100 functions',
  'Up to 10 pages sites',
  'Unlimited projects + database collections',
  '1 GB storage',
  'GitHub + private-repo deploy',
];

export const EXAMPLE_BILLS = [
  '1 sleeping app + 3 pages + 10 functions + 500MB storage = $0/month',
  '3 always-on apps (256MB each) = $10.50/month',
  'Extra 10 pages unlocked = $10.00 one-time',
  '10 extra functions unlocked = $5.00 one-time',
];
