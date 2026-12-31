/**
 * Platform metrics sampler: records the API host's load, memory, database connections and database
 * round-trip time once a minute, and summarises the last 24 hours by hour for the admin console.
 * Uses only what this process can measure itself, so it works without extra AWS permissions.
 * Runs on the one instance that owns the scheduler; with more instances, each should tag its host name.
 */
'use strict';
const os = require('os');
const db = require('../config/db');
const { log } = require('../utils/logger');

const HOST = os.hostname();
const RETENTION_DAYS = 3;

async function ensureTable() {
  await db.query(`CREATE TABLE IF NOT EXISTS platform_metrics (
    ts TIMESTAMPTZ NOT NULL DEFAULT NOW(), host TEXT NOT NULL,
    load1 REAL, mem_used_pct REAL, db_conns INT, db_ms REAL)`);
  await db.query(`CREATE INDEX IF NOT EXISTS platform_metrics_ts ON platform_metrics (ts)`);
}

async function sampleOnce() {
  const total = os.totalmem();
  const memPct = ((total - os.freemem()) / total) * 100;
  let dbConns = null, dbMs = null;
  const t0 = Date.now();
  try {
    const r = await db.query(`SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database()`);
    dbConns = r.rows[0].n;
    dbMs = Date.now() - t0;
  } catch (e) { log.warn('[metrics] db sample failed', { error: e.message }); }
  await db.query(
    `INSERT INTO platform_metrics (host, load1, mem_used_pct, db_conns, db_ms) VALUES ($1,$2,$3,$4,$5)`,
    [HOST, os.loadavg()[0], memPct, dbConns, dbMs]).catch((e) => log.warn('[metrics] insert failed', { error: e.message }));
  await db.query(`DELETE FROM platform_metrics WHERE ts < NOW() - ($1::int * INTERVAL '1 day')`, [RETENTION_DAYS]).catch(() => {});
}

/** Hourly buckets for the last 24h: peak and average per hour, plus the single busiest hour. */
async function last24h() {
  await ensureTable();
  const r = await db.query(`
    SELECT date_trunc('hour', ts) AS hour,
      ROUND(MAX(load1)::numeric, 2) AS load_peak, ROUND(AVG(load1)::numeric, 2) AS load_avg,
      ROUND(MAX(mem_used_pct)::numeric, 1) AS mem_peak,
      MAX(db_conns) AS conns_peak,
      ROUND(MAX(db_ms)::numeric, 0) AS db_ms_peak, ROUND(AVG(db_ms)::numeric, 0) AS db_ms_avg,
      COUNT(*)::int AS samples
    FROM platform_metrics WHERE ts >= NOW() - INTERVAL '24 hours'
    GROUP BY 1 ORDER BY 1`);
  const hours = r.rows;
  const busiest = hours.reduce((best, h) => (!best || Number(h.load_peak) > Number(best.load_peak) ? h : best), null);
  const dbBusiest = hours.reduce((best, h) => (!best || Number(h.db_ms_peak) > Number(best.db_ms_peak) ? h : best), null);
  return { host: HOST, hours, busiest_hour: busiest ? busiest.hour : null, slowest_db_hour: dbBusiest ? dbBusiest.hour : null, cpus: os.cpus().length };
}

let timer = null;
function startSampler() {
  if (timer) return;
  const run = () => ensureTable().then(sampleOnce).catch((e) => log.warn('[metrics] sampler failed', { error: e.message }));
  setTimeout(run, 15 * 1000).unref();
  timer = setInterval(run, 60 * 1000);
  timer.unref();
}

module.exports = { sampleOnce, last24h, startSampler, ensureTable };
