/**
 * Hosting price, as the backend bills it (services/creditService METER_RATES.hosting_ram and hostingMeteringService):
 * $4.00 per 256 MB block per month, charged per hour while the app runs (sleeping apps are not charged).
 * A RAM size is rounded up to whole 256 MB blocks. Keep this in step with the backend rate.
 */
export const BLOCK_MB = 256;
export const RAM_OPTIONS_MB = [256, 512, 1024, 2048];
export const DOLLARS_PER_BLOCK_MONTH = 4;
export const HOURS_PER_MONTH = 730;

export const blocksFor = (ramMb: number) => Math.max(1, Math.ceil((ramMb || BLOCK_MB) / BLOCK_MB));
export const perMonthUsd = (ramMb: number) => blocksFor(ramMb) * DOLLARS_PER_BLOCK_MONTH;
export const perHourUsd = (ramMb: number) => (blocksFor(ramMb) * DOLLARS_PER_BLOCK_MONTH) / HOURS_PER_MONTH;

export const money = (n: number) => `$${n.toFixed(2)}`;
/** Hourly amounts are small: show enough digits to be exact to a tenth of a cent. */
export const moneyHour = (n: number) => `$${n.toFixed(4)}`;

export const ramLabel = (ramMb: number) => (ramMb >= 1024 ? `${(ramMb / 1024).toFixed(ramMb % 1024 ? 1 : 0)} GB` : `${ramMb} MB`);

/** One line for a RAM size, e.g. "512 MB · $0.0110/hour · $8.00/month". */
export function priceLine(ramMb: number) {
  return `${ramLabel(ramMb)} · ${moneyHour(perHourUsd(ramMb))}/hour · ${money(perMonthUsd(ramMb))}/month`;
}

/** Dedicated plans: one whole node for the app. Same numbers as backend/config/hostingPlans.js. */
export const DEDICATED_PLANS = [
  { id: 'dedicated-2gb', label: 'Dedicated 2 GB', ram_mb: 2048, price_month_usd: 33 },
  { id: 'dedicated-4gb', label: 'Dedicated 4 GB', ram_mb: 4096, price_month_usd: 65 },
  { id: 'dedicated-8gb', label: 'Dedicated 8 GB', ram_mb: 8192, price_month_usd: 131 },
  { id: 'dedicated-16gb', label: 'Dedicated 16 GB', ram_mb: 16384, price_month_usd: 262 },
] as const;
export type DedicatedPlanId = (typeof DEDICATED_PLANS)[number]['id'];
