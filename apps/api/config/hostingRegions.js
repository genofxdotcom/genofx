/**
 * Hosting regions an app can be placed in. "Automatic" (no region) uses any active node.
 * A region is offered only when it has an active node: `available` is computed from hosting_nodes at request time.
 * Adding a region = provision a node there (HOSTING_REGION per pool) and it becomes available here.
 */
const REGIONS = [
  { code: 'ap-south-1',     name: 'Mumbai',       country: 'India',          cc: 'in' },
  { code: 'us-east-1',      name: 'N. Virginia',  country: 'United States',  cc: 'us' },
  { code: 'us-west-2',      name: 'Oregon',       country: 'United States',  cc: 'us' },
  { code: 'eu-west-1',      name: 'Dublin',       country: 'Ireland',        cc: 'ie' },
  { code: 'eu-west-2',      name: 'London',       country: 'United Kingdom', cc: 'gb' },
  { code: 'eu-central-1',   name: 'Frankfurt',    country: 'Germany',        cc: 'de' },
  { code: 'ap-southeast-1', name: 'Singapore',    country: 'Singapore',      cc: 'sg' },
  { code: 'ap-northeast-1', name: 'Tokyo',        country: 'Japan',          cc: 'jp' },
  { code: 'sa-east-1',      name: 'São Paulo',    country: 'Brazil',         cc: 'br' },
];

const byCode = new Map(REGIONS.map((r) => [r.code, r]));
const isKnownRegion = (code) => byCode.has(String(code));

module.exports = { REGIONS, isKnownRegion, regionOf: (code) => byCode.get(String(code)) || null };
