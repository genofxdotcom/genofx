/**
 * doDatabase — client for the Durable-Objects SQLite database gateway
 * (worker/database-gateway, live at db.genofx.com).
 *
 * One DO instance per user database = one REAL SQLite file (the engine D1 is
 * built on). The gateway is private: only the backend calls it, with the
 * gateway key. Every response carries usage (rows read/written) which we
 * micro-charge through the credit ledger at 80% margin.
 *
 * DB_BACKEND=do flips databaseRoutes.js onto this client; 'r2' (default) keeps
 * the legacy JSON-document store until the migration is verified.
 */

const GATEWAY_URL = process.env.DB_GATEWAY_URL || 'https://db.genofx.com';
const GATEWAY_KEY = process.env.DB_GATEWAY_KEY || '';

/** Raw gateway call. Throws {status, message} on errors. */
async function gw(userId, dbName, path, { method = 'GET', body } = {}) {
  const res = await fetch(GATEWAY_URL + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      'x-gateway-key': GATEWAY_KEY,
      'x-user-id': String(userId),
      'x-db-name': String(dbName),
    },
    body: body != null ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20000),
  });
  const usage = res.headers.get('x-genofx-usage') || '';
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = new Error(data.error || `gateway ${res.status}`);
    e.status = res.status;
    throw e;
  }
  return { data, usage };
}

/** Parse the x-genofx-usage header: reads=N writes=M */
function parseUsage(usageHeader) {
  const m = /reads=(\d+) writes=(\d+)/.exec(usageHeader || '');
  return { reads: m ? parseInt(m[1], 10) : 0, writes: m ? parseInt(m[2], 10) : 0 };
}

/** Micro-charge the usage through the credit ledger (never throws — billing must not kill a query). */
async function meterUsage(userId, usage) {
  if (!usage || (!usage.reads && !usage.writes)) return;
  try {
    const credit = require('./creditService');
    if (usage.reads) await credit.meterAndCharge(userId, 'db_rows_read', usage.reads, { service: 'db' });
    if (usage.writes) await credit.meterAndCharge(userId, 'db_rows_written', usage.writes, { service: 'db' });
  } catch { /* never fail a user query on billing */ }
}

/** The DO databases a user has (registry table — R2 prefixes are gone after migration). */
async function listDatabases(userId) {
  const db = require('../config/db');
  const r = await db.query(`SELECT name, created_at FROM do_databases WHERE user_id=$1 ORDER BY created_at DESC`, [String(userId)])
    .catch(async () => {
      await db.query(`CREATE TABLE IF NOT EXISTS do_databases (user_id TEXT NOT NULL, name TEXT NOT NULL, created_at TIMESTAMPTZ DEFAULT NOW(), PRIMARY KEY (user_id, name))`);
      return { rows: [] };
    });
  return r.rows.map(x => x.name);
}

async function registerDatabase(userId, dbName) {
  // Like Cloudflare, a database has its own id (a UUID, assigned when it is created). The name is what the gateway uses.
  const db = require('../config/db');
  await db.query(`ALTER TABLE do_databases ADD COLUMN IF NOT EXISTS db_id UUID DEFAULT gen_random_uuid()`).catch(() => {});
  const r = await db.query(
    `INSERT INTO do_databases (user_id, name, db_id) VALUES ($1, $2, gen_random_uuid())
     ON CONFLICT (user_id, name) DO UPDATE SET name = EXCLUDED.name
     RETURNING db_id`, [String(userId), String(dbName)]).catch(async () => {
    await db.query(`CREATE TABLE IF NOT EXISTS do_databases (user_id TEXT NOT NULL, name TEXT NOT NULL, created_at TIMESTAMPTZ DEFAULT NOW(), PRIMARY KEY (user_id, name))`);
    await db.query(`ALTER TABLE do_databases ADD COLUMN IF NOT EXISTS db_id UUID DEFAULT gen_random_uuid()`);
    return db.query(`INSERT INTO do_databases (user_id, name, db_id) VALUES ($1, $2, gen_random_uuid())
      ON CONFLICT (user_id, name) DO UPDATE SET name = EXCLUDED.name RETURNING db_id`, [String(userId), String(dbName)]);
  });
  return r.rows[0] && r.rows[0].db_id ? String(r.rows[0].db_id) : null;
}

async function unregisterDatabase(userId, dbName) {
  const db = require('../config/db');
  await db.query(`DELETE FROM do_databases WHERE user_id=$1 AND name=$2`, [String(userId), String(dbName)]).catch(() => {});
}

// ─── API surface (mirrors the old R2 routes' semantics exactly) ───────────────

async function runSql(userId, dbName, sql, params = []) {
  const { data, usage } = await gw(userId, dbName, '/sql', { method: 'POST', body: { sql, params } });
  await meterUsage(userId, parseUsage(usage));
  return data;
}

async function listCollections(userId, dbName) {
  const { data, usage } = await gw(userId, dbName, '/collections');
  await meterUsage(userId, parseUsage(usage));
  return data.collections || [];
}

async function listDocuments(userId, dbName, collection, q) {
  const { data, usage } = await gw(userId, dbName, `/list?collection=${encodeURIComponent(collection)}${q ? '&q=' + encodeURIComponent(q) : ''}`);
  await meterUsage(userId, parseUsage(usage));
  return data; // { documents, total }
}

async function getDocument(userId, dbName, collection, id) {
  const { data, usage } = await gw(userId, dbName, `/doc?collection=${encodeURIComponent(collection)}&id=${encodeURIComponent(id)}`);
  await meterUsage(userId, parseUsage(usage));
  return data;
}

async function putDocument(userId, dbName, collection, id, doc) {
  const { data, usage } = await gw(userId, dbName, '/doc', { method: 'PUT', body: { collection, id, doc } });
  await registerDatabase(userId, dbName).catch(() => {});
  await meterUsage(userId, parseUsage(usage));
  return data;
}

async function deleteDocument(userId, dbName, collection, id) {
  const { data, usage } = await gw(userId, dbName, `/doc?collection=${encodeURIComponent(collection)}&id=${encodeURIComponent(id)}`, { method: 'DELETE' });
  await meterUsage(userId, parseUsage(usage));
  return data;
}

async function deleteCollection(userId, dbName, collection) {
  const { data, usage } = await gw(userId, dbName, `/collection?collection=${encodeURIComponent(collection)}`, { method: 'DELETE' });
  await meterUsage(userId, parseUsage(usage));
  return data;
}

async function deleteDatabase(userId, dbName) {
  const { data, usage } = await gw(userId, dbName, '/db', { method: 'DELETE' });
  await unregisterDatabase(userId, dbName);
  return data;
}

async function importDocs(userId, dbName, docs) {
  const { data, usage } = await gw(userId, dbName, '/import', { method: 'POST', body: { docs } });
  await registerDatabase(userId, dbName).catch(() => {});
  await meterUsage(userId, parseUsage(usage));
  return data;
}

async function stats(userId, dbName) {
  const { data } = await gw(userId, dbName, '/stats');
  return data;
}

module.exports = {
  listDatabases, registerDatabase, unregisterDatabase,
  runSql, listCollections, listDocuments, getDocument, putDocument, deleteDocument,
  deleteCollection, deleteDatabase, importDocs, stats, parseUsage,
};
