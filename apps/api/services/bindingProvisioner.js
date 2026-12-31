/**
 * bindingProvisioner — the one place that turns a wrangler-style binding config into real resources.
 * Used by workers AND functions (same runtime, same semantics as Cloudflare's automatic provisioning):
 *
 *   services        [{binding, service}]     service = target WORKER slug (same owner) -> __targetId, else 422
 *   queues.producers [{binding, queue}]       queue created if missing
 *   queues.consumers [{queue, max_batch_size, max_retries}]  queue created/pointed at THIS consumer
 *   d1_databases    [{binding, database_name, database_id?}] DO database registered; database_id written back
 *   kv_namespaces   [{binding, id?}]           stable id assigned when missing
 *   r2_buckets      [{binding, bucket?}]       prefix-scoped storage — nothing to create, recorded
 *
 * Returns the config with provisioned ids filled in and a `provisioned` list for the row.
 */
const db = require('../config/db');
const { log } = require('../utils/logger');

function hasBindings(config) {
  const c = config || {};
  return !!((Array.isArray(c.d1_databases) && c.d1_databases.length)
    || (Array.isArray(c.kv_namespaces) && c.kv_namespaces.length)
    || (Array.isArray(c.r2_buckets) && c.r2_buckets.length)
    || (Array.isArray(c.secrets) && c.secrets.length) || (Array.isArray(c.secrets_store_secrets) && c.secrets_store_secrets.length)
    || (Array.isArray(c.services) && c.services.length)
    || (c.queues && ((c.queues.producers || []).length || (c.queues.consumers || []).length))
    || (c.triggers && Array.isArray(c.triggers.crons) && c.triggers.crons.length));
}

/** Service bindings: target must be one of the owner's workers. Sets __targetId. */
async function resolveServiceBindings(userId, config) {
  for (const sv of (Array.isArray(config.services) ? config.services : [])) {
    if (!sv.binding || !sv.service) continue;
    const t = await db.query(`SELECT id FROM user_workers WHERE user_id=$1 AND slug=$2`, [String(userId), String(sv.service).toLowerCase()]);
    if (!t.rows[0]) {
      throw Object.assign(new Error(`Service binding "${sv.binding}": no worker named "${sv.service}" in your account. Create it first, or fix the service name in wrangler.toml.`), { status: 422 });
    }
    sv.__targetId = t.rows[0].id;
  }
}

/** Queue producers exist (created if missing); consumers are pointed at this runtime. */
async function provisionQueues(userId, config, consumerId) {
  const qs = require('./queueService');
  const provisioned = [];
  for (const qp of (config.queues && Array.isArray(config.queues.producers) ? config.queues.producers : [])) {
    const name = qp.queue || qp.binding;
    if (!name) continue;
    if (!(await qs.findQueue(userId, name))) { await qs.createQueue(userId, name, {}); provisioned.push({ type: 'queue', name }); }
  }
  for (const qc of (config.queues && Array.isArray(config.queues.consumers) ? config.queues.consumers : [])) {
    if (!qc.queue) continue;
    const existing = await qs.findQueue(userId, qc.queue);
    if (existing) {
      await db.query(`UPDATE genofx_queues SET consumer_worker_id=$2, max_batch_size=$3, max_retries=$4 WHERE id=$1`,
        [existing.id, consumerId, Math.min(100, qc.max_batch_size || 10), Math.min(10, qc.max_retries != null ? qc.max_retries : 3)]);
    } else {
      await qs.createQueue(userId, qc.queue, { consumerWorkerId: consumerId, maxBatchSize: qc.max_batch_size, maxRetries: qc.max_retries });
      provisioned.push({ type: 'queue', name: qc.queue });
    }
  }
  return provisioned;
}

/** D1: register the database (DO-backed) and write its id back into the config. */
async function provisionD1(userId, config) {
  // A database named in the wrangler file is created when it does not exist; its id is a UUID (as on Cloudflare).
  // The name is kept as the key the gateway uses. Redeploys reuse the same database.
  const doDb = require('./doDatabase');
  const provisioned = [];
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  for (const d of (Array.isArray(config.d1_databases) ? config.d1_databases : [])) {
    const name = d.database_name || d.binding;
    if (!name) continue;
    if (!d.database_id || !UUID.test(String(d.database_id))) {
      const id = await doDb.registerDatabase(userId, name);
      if (id) d.database_id = id;
      provisioned.push({ type: 'd1', name, id });
    }
    d.database_name = name;
  }
  return provisioned;
}

/** Secrets: a binding to a secret in the wrangler file (secrets_store_secrets). The value is never in the file. It is
 *  read from the account or function secrets store. A missing secret is reported (the build log and the bindings tab);
 *  the Worker gets env.<BINDING>.get() once the secret is set. */
async function checkSecrets(userId, config, ownerId) {
  const declared = Array.isArray(config.secrets) ? config.secrets : (Array.isArray(config.secrets_store_secrets) ? config.secrets_store_secrets : []);
  if (!declared.length) return [];
  let env = {};
  try { env = await require('./secretsService').resolveEnvForFunction(userId, ownerId); } catch { env = {}; }
  const missing = [];
  for (const sec of declared) {
    if (!sec.binding || !sec.secret_name) continue;
    if (!(sec.secret_name in env)) missing.push(sec.secret_name);
  }
  config.missing_secrets = missing;
  return missing;
}

/** KV: each binding is a namespace of the KV service (kv_namespaces). Created once per owner and binding; a redeploy reuses it,
 *  so the data stays. An id given in the config is used when it is one of this account's namespaces. */
/** The name a Worker or function has in the dashboard (its title for the services it provisions). */
async function ownerName(ownerId) {
  const r = await db.query(`SELECT name FROM user_functions WHERE id::text=$1 UNION ALL SELECT name FROM user_workers WHERE id::text=$1 UNION ALL SELECT name FROM user_sites WHERE id::text=$1 LIMIT 1`, [String(ownerId)]).catch(() => ({ rows: [] }));
  return (r.rows[0] && r.rows[0].name) || String(ownerId);
}

/** R2 buckets: the bucket is a folder in the account's storage (workers/<bucket>/), created now so it shows in Storage. */
async function provisionR2(userId, config) {
  const provisioned = [];
  const buckets = (Array.isArray(config.r2_buckets) ? config.r2_buckets : []).map((b) => b.bucket || b.bucket_name || b.binding).filter(Boolean);
  if (!buckets.length) return provisioned;
  const jwt = require('jsonwebtoken');
  const token = jwt.sign({ sub: String(userId), scope: 'function_bindings', type: 'service' }, require('../utils/requireSecret').getAuthJwtSecret(), { expiresIn: '5m' });
  const base = process.env.PUBLIC_API_URL || 'https://api.genofx.com';
  for (const bucket of [...new Set(buckets)]) {
    const r = await fetch(`${base}/api/drive/mkdir`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ name: String(bucket), path: '/workers' }) }).catch(() => null);
    if (r && (r.ok || r.status === 409)) provisioned.push({ type: 'r2', name: bucket });
    else log.warn('[bindings] bucket folder not created', { bucket, status: r && r.status });
  }
  return provisioned;
}
async function provisionKV(userId, config, ownerId) {
  const provisioned = [];
  for (const k of (Array.isArray(config.kv_namespaces) ? config.kv_namespaces : [])) {
    if (!k.binding) continue;
    const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (k.id && UUID.test(String(k.id))) {
      const own = await db.query('SELECT id FROM kv_namespaces WHERE id = $1 AND user_id = $2', [k.id, String(userId)]).catch(() => ({ rows: [] }));
      if (own.rows[0]) continue;
    }
    const title = `${await ownerName(ownerId)}:${k.binding}`.slice(0, 80);
    const r = await db.query(
      `INSERT INTO kv_namespaces (user_id, title) VALUES ($1, $2) ON CONFLICT (user_id, title) DO UPDATE SET title = EXCLUDED.title RETURNING id`,
      [String(userId), title]);
    k.id = r.rows[0].id;
    provisioned.push({ type: 'kv', name: k.binding, id: k.id });
  }
  return provisioned;
}

/**
 * Full preparation for a deploy. `ownerId` is the worker or function id that runs the code.
 * Mutates and returns config; returns { config, provisioned }.
 */
async function prepare(userId, config, ownerId) {
  const c = config || {};
  await resolveServiceBindings(userId, c);
  const provisioned = [
    ...(await provisionQueues(userId, c, ownerId)),
    ...(await provisionD1(userId, c)),
    ...(await provisionKV(userId, c, ownerId)),
    ...(await provisionR2(userId, c)),
  ];
  await checkSecrets(userId, c, ownerId);
  if (provisioned.length) log.info('[bindings] provisioned', { owner: ownerId, count: provisioned.length, items: provisioned });
  return { config: c, provisioned };
}

module.exports = { hasBindings, prepare, resolveServiceBindings, provisionQueues, provisionD1, provisionKV, checkSecrets };
