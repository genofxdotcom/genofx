/**
 * hostingMeteringService — pay-as-you-go hosting billing, charged continuously from credits.
 *
 * Replaces the monthly cron that never worked (it was never started AND read a `hosting_usage`
 * table that nothing writes to). Pricing is $4.00 per 256MB per month; we meter it per HOUR:
 *     cost/hour = ceil(ram/256) × 400¢ / 730h  (≈ 0.548¢ per 256MB-hour; the rate is METER_RATES.hosting_ram)
 *
 * How it stays correct:
 *  - Runs every few minutes. Each run charges for the time elapsed since `last_billed_at`,
 *    so it is not tied to the wall clock — a missed run is simply caught up next time.
 *  - Credits are whole cents, so the sub-cent remainder is carried in `billing_carry_cents`
 *    and nothing is ever lost or rounded up per run.
 *  - Idempotent: charging then stamping `last_billed_at` means a second run at the same
 *    instant charges 0. A Postgres advisory lock prevents two instances double-running.
 *  - Catch-up is capped (MAX_CATCHUP_HOURS) so a platform outage never bills users for downtime.
 *  - Only apps that are actually holding resources are billed: running / unhealthy / crashed.
 *    Sleeping, stopped, failed, building and deleted apps are free, and their clock resets so
 *    waking an app after a long sleep never back-charges the sleep.
 *  - Insufficient credits → the app is put to sleep (hard stop at $0, per the pricing page) and
 *    a deployment-history entry explains why.
 */
const db = require('../config/db');
const { log } = require('../utils/logger');
const creditService = require('./creditService');

const HOURS_PER_MONTH = 730;
const BLOCK_MB = 256;
const BILLABLE = ['running', 'unhealthy', 'crashed'];
const MAX_CATCHUP_HOURS = 3;
// A crashed app whose container is GONE holds no resources — after this window the
// billing clock stops (no charge for a corpse). Restartable crash-LOOP containers
// keep billing normally; this only caps the 'crashed' row state.
const MAX_CRASHED_HOURS = 24;
// A crashed app whose container is GONE holds no resources — after this window the
// billing clock stops (no charge for a corpse). Restartable crash-LOOP containers
// keep billing normally; this only caps the 'crashed' row state.
const LOCK_ID = 7410001;

const centsPerBlockMonth = () => creditService.METER_RATES.hosting_ram.cents_per_unit;
/** Hourly price in cents for an app of `ramMb`. */
function hourlyCents(ramMb) {
  return Math.ceil((ramMb || BLOCK_MB) / BLOCK_MB) * centsPerBlockMonth() / HOURS_PER_MONTH;
}

/** Cents per hour for an app: a dedicated plan pays its plan price; shared apps pay per 256 MB block. */
function appHourlyCents(app) {
  if (app.plan && String(app.plan).startsWith('dedicated-')) {
    const plan = require('../config/hostingPlans').planById(app.plan);
    if (plan) return plan.price_month_usd * 100 / HOURS_PER_MONTH;
  }
  return hourlyCents(app.ram_limit_mb);
}

async function pauseForCredits(app, hosting, scheduler) {
  try {
    if (app.coolify_app_uuid && app.coolify_url) await hosting.stopApp({ coolify_url: app.coolify_url, coolify_token: app.coolify_token }, app.coolify_app_uuid);
  } catch (e) { log.warn('[metering] stopApp failed (marking sleeping anyway)', { app: app.id, error: e.message }); }
  await db.query(`UPDATE hosting_apps SET status='sleeping', sleeps_at=NOW(), last_billed_at=NULL, billing_carry_cents=0, health=NULL, last_error='Paused: out of credits', updated_at=NOW() WHERE id=$1`, [app.id]);
  if (app.node_id) await scheduler.releaseRam(app.node_id, app.ram_limit_mb).catch(() => {});
  await db.query(`INSERT INTO hosting_deployments (app_id, status, phase, trigger, error, completed_at) VALUES ($1,'cancelled','Paused','billing','Out of credits — app paused. Add credits and wake it to resume.', NOW())`, [app.id]).catch(() => {});
}

/**
 * One metering pass. `now` is injectable so tests can fast-forward time.
 * `onlyUsers` (array of user ids) restricts the pass — used by tests so a fast-forwarded clock can never touch real users.
 * @returns {{ billed:number, charged_cents:number, paused:number, started:number, reset:number, skipped?:boolean }}
 */
async function runMetering({ now = new Date(), onlyUsers = null } = {}) {
  const hosting = require('./hostingService');
  const scheduler = require('./hostingScheduler');
  const out = { billed: 0, charged_cents: 0, paused: 0, started: 0, reset: 0 };

  const lock = await db.query('SELECT pg_try_advisory_lock($1) AS ok', [LOCK_ID]).catch(() => ({ rows: [{ ok: true }] }));
  if (!lock.rows[0].ok) return { ...out, skipped: true };
  try {
    // Apps that stopped holding resources: reset their clock so a later wake is not back-charged.
    const scope = onlyUsers ? ' AND user_id = ANY($2)' : '';
    const reset = await db.query(`UPDATE hosting_apps SET last_billed_at=NULL, billing_carry_cents=0 WHERE last_billed_at IS NOT NULL AND NOT (status = ANY($1))${scope}`, onlyUsers ? [BILLABLE, onlyUsers] : [BILLABLE]);
    out.reset = reset.rowCount || 0;

    const { rows } = await db.query(
      `SELECT a.id, a.user_id, a.name, a.ram_limit_mb, a.plan, a.status, a.node_id, a.coolify_app_uuid, a.last_billed_at,
              COALESCE(a.billing_carry_cents,0)::float AS carry, n.coolify_url, n.coolify_token
       FROM hosting_apps a LEFT JOIN hosting_nodes n ON n.id=a.node_id
       WHERE a.status = ANY($1)${onlyUsers ? ' AND a.user_id = ANY($2)' : ''}`, onlyUsers ? [BILLABLE, onlyUsers] : [BILLABLE]);

    for (const app of rows) {
      try {
        if (!app.last_billed_at) { // first time we see it running: start the clock, no back-charge
          await db.query(`UPDATE hosting_apps SET last_billed_at=$2 WHERE id=$1`, [app.id, now]); out.started++; continue;
        }
        if (app.status === 'crashed') {
          const crashedH = (now.getTime() - new Date(app.last_billed_at).getTime()) / 3600000;
          if (crashedH > MAX_CRASHED_HOURS) { // stop the clock, don't back-charge a dead container
            await db.query(`UPDATE hosting_apps SET last_billed_at=$2, billing_carry_cents=0 WHERE id=$1`, [app.id, now]);
            continue;
          }
        }
        const elapsedH = (now.getTime() - new Date(app.last_billed_at).getTime()) / 3600000;
        if (elapsedH <= 0) continue;
        const hours = Math.min(elapsedH, MAX_CATCHUP_HOURS);
        const exact = app.carry + appHourlyCents(app) * hours;
        const whole = Math.floor(exact);
        const frac = exact - whole;

        if (whole > 0) {
          const r = await require('./creditLedger').apply(app.user_id, -whole, { type: 'usage', meter: 'hosting_ram', description: `Hosting ${app.name}: ${Math.ceil(app.ram_limit_mb / BLOCK_MB)}×256MB for ${hours.toFixed(2)}h` });
          if (!r.ok) { await pauseForCredits(app, hosting, scheduler); out.paused++; log.warn('[metering] paused app: insufficient credits', { app: app.id, user: app.user_id }); continue; }
          out.charged_cents += whole;
          // the usage record must match the bill: count the RAM blocks billed this period (hours x blocks) as hosting usage
          await require('./meterService').record(app.user_id, 'hosting', 'hosting_ram', Math.ceil(app.ram_limit_mb / BLOCK_MB) * hours).catch(() => {});
        }
        await db.query(`UPDATE hosting_apps SET last_billed_at=$2, billing_carry_cents=$3 WHERE id=$1`, [app.id, now, frac]);
        out.billed++;
      } catch (e) { log.error('[metering] app failed', { app: app.id, error: e.message }); }
    }
    if (out.billed || out.paused) log.info('[metering] pass complete', out);
    return out;
  } finally {
    await db.query('SELECT pg_advisory_unlock($1)', [LOCK_ID]).catch(() => {});
  }
}


// ─── Pages storage billing (pro-rated, carry-cents, idempotent) ────────────────
// $0.08/GB-month on live sites' real bytes (user_sites.storage_bytes). The same
// correctness pattern as RAM metering: bill elapsed time, carry fractions, reset
// the clock for users with nothing live, hard-stop at $0 (delete nothing — a
// site with no credits just stops accruing; it still serves, storage billing is
// an accrual not a gate). Free tier applies inside creditService.meterAndCharge
// via the recorded usage (storage_gb monthly allowance).
const STORAGE_TABLE = 'storage_billing_state';
async function ensureStorageTable() {
  await db.query(`CREATE TABLE IF NOT EXISTS ${STORAGE_TABLE} (
    user_id TEXT PRIMARY KEY,
    last_billed_at TIMESTAMPTZ,
    carry_cents REAL DEFAULT 0
  )`).catch(() => {});
}

/** One storage billing pass. GB = the user's live pages bytes. */
async function runStorageMetering({ now = new Date(), onlyUsers = null } = {}) {
  await ensureStorageTable();
  const out = { billed: 0, charged_cents: 0, started: 0 };
  // Pages sites and hosting snapshots, one storage meter, one rate (services/creditService METER_RATES.storage)
  const { rows: users } = await db.query(
    `SELECT user_id, SUM(bytes)::float AS bytes FROM (
       SELECT s.user_id::text AS user_id, s.storage_bytes::bigint AS bytes FROM user_sites s WHERE s.status='live'${onlyUsers ? ' AND s.user_id::text = ANY($1::text[])' : ''}
       UNION ALL
       SELECT n.user_id, n.size_bytes FROM hosting_snapshots n WHERE n.status='ready'${onlyUsers ? ' AND n.user_id = ANY($1::text[])' : ''}
     ) x GROUP BY user_id`, onlyUsers ? [onlyUsers] : []);
  const rate = creditService.METER_RATES.storage;   // cents per GB-month
  for (const u of users) {
    try {
      const gb = Math.max(0, (u.bytes || 0) / (1024 * 1024 * 1024) - 1); // advertised: first 1GB free
      if (gb <= 0) continue;
      const st = await db.query(`SELECT last_billed_at, COALESCE(carry_cents,0)::float AS carry FROM ${STORAGE_TABLE} WHERE user_id=$1`, [u.user_id]);
      let row = st.rows[0];
      if (!row || !row.last_billed_at) {
        await db.query(`INSERT INTO ${STORAGE_TABLE} (user_id, last_billed_at) VALUES ($1,$2)
          ON CONFLICT (user_id) DO UPDATE SET last_billed_at=$2`, [u.user_id, now]);
        out.started++; continue;
      }
      const elapsedH = (now.getTime() - new Date(row.last_billed_at).getTime()) / 3600000;
      if (elapsedH <= 0) continue;
      const hours = Math.min(elapsedH, MAX_CATCHUP_HOURS * 8); // outage cap: 24h
      const exact = row.carry + gb * rate.cents_per_unit * (hours / HOURS_PER_MONTH);
      const whole = Math.floor(exact);
      const frac = exact - whole;
      if (whole > 0) {
        const r = await require('./creditLedger').apply(u.user_id, -whole, { type: 'usage', meter: 'storage', description: `Pages storage: ${gb.toFixed(2)}GB for ${hours.toFixed(1)}h`, allowNegative: false });
        if (r.ok) out.charged_cents += whole; else { /* $0 balance: stop the clock so it never back-charges */ await db.query(`UPDATE ${STORAGE_TABLE} SET last_billed_at=$2, carry_cents=0 WHERE user_id=$1`, [u.user_id, now]); continue; }
      }
      await db.query(`UPDATE ${STORAGE_TABLE} SET last_billed_at=$2, carry_cents=$3 WHERE user_id=$1`, [u.user_id, now, frac]);
      out.billed++;
    } catch (e) { log.warn('[storage-metering] user failed', { user: u.user_id, error: e.message }); }
  }
  if (out.billed || out.charged_cents) log.info('[storage-metering] pass complete', out);
  return out;
}

// ─── Database storage billing (Durable Objects SQLite bytes, pro-rated) ───────
// Advertised: $1.00/GB-month, first 5GB free (mirrors Cloudflare's SQL storage free tier).
// Source = the user's real DO database bytes via the gateway stats endpoint.
const DB_STORAGE_TABLE = 'db_storage_billing_state';
const DB_FREE_GB = 5;
async function runDbStorageMetering({ now = new Date() } = {}) {
  await db.query(`CREATE TABLE IF NOT EXISTS ${DB_STORAGE_TABLE} (user_id TEXT PRIMARY KEY, last_billed_at TIMESTAMPTZ, carry_cents REAL DEFAULT 0)`).catch(() => {});
  const out = { billed: 0, charged_cents: 0, started: 0 };
  const doDb = require('./doDatabase');
  const { rows: dbs } = await db.query(`SELECT user_id, name FROM do_databases`).catch(() => ({ rows: [] }));
  const bytesByUser = {};
  for (const d of dbs) {
    try { const s = await doDb.stats(d.user_id, d.name); bytesByUser[d.user_id] = (bytesByUser[d.user_id] || 0) + (s.storage_bytes || 0); }
    catch (e) { log.warn('[db-storage] stats failed', { user: d.user_id, db: d.name, error: e.message }); }
  }
  const rate = creditService.METER_RATES.db_storage;   // cents per GB-month
  for (const [userId, bytes] of Object.entries(bytesByUser)) {
    try {
      const gb = Math.max(0, bytes / (1024 * 1024 * 1024) - DB_FREE_GB);
      if (gb <= 0) continue;
      const st = await db.query(`SELECT last_billed_at, COALESCE(carry_cents,0)::float AS carry FROM ${DB_STORAGE_TABLE} WHERE user_id=$1`, [userId]);
      const row = st.rows[0];
      if (!row || !row.last_billed_at) {
        await db.query(`INSERT INTO ${DB_STORAGE_TABLE} (user_id, last_billed_at) VALUES ($1,$2) ON CONFLICT (user_id) DO UPDATE SET last_billed_at=$2`, [userId, now]);
        out.started++; continue;
      }
      const elapsedH = (now.getTime() - new Date(row.last_billed_at).getTime()) / 3600000;
      if (elapsedH <= 0) continue;
      const hours = Math.min(elapsedH, MAX_CATCHUP_HOURS * 8);
      const exact = row.carry + gb * rate.cents_per_unit * (hours / HOURS_PER_MONTH);
      const whole = Math.floor(exact);
      const frac = exact - whole;
      if (whole > 0) {
        const r = await require('./creditLedger').apply(userId, -whole, { type: 'usage', meter: 'db_storage', description: `Database storage: ${gb.toFixed(2)}GB over free 5GB for ${hours.toFixed(1)}h`, allowNegative: false });
        if (r.ok) out.charged_cents += whole;
        else await db.query(`UPDATE ${DB_STORAGE_TABLE} SET last_billed_at=$2, carry_cents=0 WHERE user_id=$1`, [userId, now]);
      }
      await db.query(`UPDATE ${DB_STORAGE_TABLE} SET last_billed_at=$2, carry_cents=$3 WHERE user_id=$1`, [userId, now, frac]);
      out.billed++;
    } catch (e) { log.warn('[db-storage] user failed', { user: userId, error: e.message }); }
  }
  if (out.billed || out.charged_cents) log.info('[db-storage] pass complete', out);
  return out;
}

module.exports = { runMetering, runStorageMetering, runDbStorageMetering, hourlyCents, BILLABLE, HOURS_PER_MONTH };
