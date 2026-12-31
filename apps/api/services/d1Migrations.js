/**
 * D1 migrations at deploy time (wrangler's convention: ./migrations/NNNN_name.sql).
 *
 * The build runner copies migrations/*.sql into the artifact. At deploy, before the new code goes live:
 *  - each file is applied once, in file-name order, to the first D1 binding of the Worker's wrangler config
 *  - the applied names are kept in the table d1_migrations (same name and columns wrangler uses)
 *  - a failing file stops the deploy: the previous version keeps serving, and earlier files stay applied
 *    (the same behaviour as `wrangler d1 migrations apply`)
 */
const doDb = require('./doDatabase');

const TABLE = 'd1_migrations';

/** The database a migration runs against: the first D1 binding's database. */
function targetOf(d1Bindings) {
  const d = Array.isArray(d1Bindings) ? d1Bindings[0] : null;
  if (!d) return null;
  return d.database_name || d.database_id || d.binding || null;
}

/**
 * Apply the pending migrations. `files` are { path: 'migrations/0001_x.sql', content: Buffer }.
 * Returns { database, applied: [names], skipped: [names] }.
 */
async function applyAll(userId, d1Bindings, files) {
  const migrations = files
    .filter((f) => /^migrations\/[^/]+\.sql$/.test(f.path))
    .map((f) => ({ name: f.path.slice('migrations/'.length), sql: f.content.toString('utf8') }))
    .sort((a, b) => a.name.localeCompare(b.name));
  if (!migrations.length) return { database: null, applied: [], skipped: [] };

  const database = targetOf(d1Bindings);
  if (!database) throw new Error('migrations/ has files, but the Worker has no D1 database binding to apply them to');

  await doDb.runSql(userId, database,
    `CREATE TABLE IF NOT EXISTS ${TABLE} (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE, applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`);
  const seen = await doDb.runSql(userId, database, `SELECT name FROM ${TABLE}`);
  const done = new Set((seen?.results || []).map((r) => r.name));

  const applied = [];
  const skipped = [];
  for (const m of migrations) {
    if (done.has(m.name)) { skipped.push(m.name); continue; }
    if (!m.sql.trim()) { throw new Error(`migration ${m.name} is empty`); }
    try {
      // one script, no parameters: the gateway runs its statements in order, the same as D1 does
      await doDb.runSql(userId, database, m.sql);
    } catch (e) {
      throw new Error(`migration ${m.name} failed: ${e.message}`);
    }
    await doDb.runSql(userId, database, `INSERT INTO ${TABLE} (name) VALUES (?)`, [m.name]);
    applied.push(m.name);
  }
  return { database, applied, skipped };
}

module.exports = { applyAll, targetOf };
