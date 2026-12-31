const { sendError } = require('../utils/sendError');
/**
 * GenofX Workers — deploy Cloudflare-style Workers (wrangler.toml) on GenofX.
 *
 * A Worker = code (`export default { fetch(request, env), scheduled(event, env, ctx) }`)
 * + wrangler config. Bindings map to GenofX services (services/workerRuntime.js).
 * Serves at https://{slug}-{username}.genofx.tech and https://function.genofx.com/{id}.
 *
 * Rewrite (2026-11-29): versioned deployments with rollback (worker_versions,
 * last 10 kept), cron triggers executed via EventBridge (workerCrons), worker
 * secrets through the platform secrets store (secretsService), strict
 * deploying→active|error status machine.
 *
 * Routes:
 *   GET    /api/workers                     — list
 *   POST   /api/workers                     — create + deploy {name, code, config|wranglerToml, secrets?}
 *   GET    /api/workers/:id                 — detail (bindingMap)
 *   PUT    /api/workers/:id                 — update code/config + redeploy
 *   DELETE /api/workers/:id                 — delete (crons + lambda + rows)
 *   GET    /api/workers/:id/versions        — version history
 *   POST   /api/workers/:id/versions/:v/activate — rollback to a version
 */
const express = require('express');
const router = express.Router();
const { requireAuth } = require('../middleware/auth');
const db = require('../config/db');
const { log } = require('../utils/logger');

db.query(`
  CREATE TABLE IF NOT EXISTS user_workers (
    id            TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    user_id       TEXT NOT NULL,
    name          TEXT NOT NULL,
    slug          TEXT NOT NULL,
    code          TEXT,
    config        JSONB DEFAULT '{}'::jsonb,
    wrangler_toml TEXT,
    env_vars      JSONB DEFAULT '{}'::jsonb,
    status        TEXT DEFAULT 'deploying',
    last_error    TEXT,
    invocations   INT DEFAULT 0,
    lambda_arn    TEXT,
    public_hostname TEXT,
    cron_rules    JSONB,
    crons         JSONB,
    created_at    TIMESTAMPTZ DEFAULT NOW(),
    updated_at    TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE (user_id, slug)
  );
  CREATE TABLE IF NOT EXISTS worker_versions (
    id            TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    worker_id     TEXT NOT NULL,
    version       INT NOT NULL,
    code          TEXT NOT NULL,
    config        JSONB DEFAULT '{}'::jsonb,
    wrangler_toml TEXT,
    created_at    TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE (worker_id, version)
  );
`).catch(() => {});
db.query(`ALTER TABLE user_workers ADD COLUMN IF NOT EXISTS public_hostname TEXT, ADD COLUMN IF NOT EXISTS cron_rules JSONB, ADD COLUMN IF NOT EXISTS crons JSONB`).catch(() => {});

const lambdaDeploy = require('../services/lambdaDeployService');
const workerRuntime = require('../services/workerRuntime');
const workerCrons = require('../services/workerCrons');
const { parseWranglerToml } = require('../services/wranglerParser');
const meter = require('../services/meterService');
const hostSvc = require('../services/publicHostname');

function parseConfig(configOrToml) {
  if (typeof configOrToml === 'string') return parseWranglerToml(configOrToml);
  if (configOrToml && typeof configOrToml === 'object') {
    if (typeof configOrToml.wranglerToml === 'string') return parseWranglerToml(configOrToml.wranglerToml);
    return configOrToml;
  }
  return {};
}

function serviceToken(userId, workerId) {
  const jwt = require('jsonwebtoken');
  const secret = require('../utils/requireSecret').getAuthJwtSecret();
  return jwt.sign({ sub: userId, scope: 'function_bindings', worker_id: workerId, type: 'service' }, secret, { expiresIn: '365d' });
}

/** Deploy worker code+config to Lambda, snapshot a version, sync cron triggers. */
async function deployWorker(userId, worker, { versions = true, message = null } = {}) {
  const config = typeof worker.config === 'string' ? JSON.parse(worker.config) : (worker.config || {});

  // Bindings are prepared by the shared provisioner (service resolution, queue wiring, D1/KV ids).
  await require('../services/bindingProvisioner').prepare(userId, config, worker.id);

  const source = workerRuntime.buildWorkerSource(worker.code, config);
  const token = await serviceToken(userId, worker.id);
  const secretsEnv = await require('../services/secretsService').resolveEnvForWorker(userId, worker.id).then(r => r.env || r).catch(() => ({}));
  // wrangler limits.cpu_ms -> Lambda timeout seconds (clamped)
  const cpuMs = config.limits && Number(config.limits.cpu_ms) > 0 ? Number(config.limits.cpu_ms) : 0;
  const timeout = cpuMs ? Math.min(900, Math.max(1, Math.ceil(cpuMs / 1000))) : 10;
  const result = await lambdaDeploy.deployFunction({
    functionId: worker.id,
    userId,
    code: source,
    envVars: { ...(secretsEnv || {}) },
    config: { timeout, memory: 256 },
    userToken: token,
  });
  await db.query(`UPDATE user_workers SET lambda_arn=$2, status='active', last_error=NULL, updated_at=NOW() WHERE id=$1`, [worker.id, result.lambdaArn]);

  // version snapshot (keep last 10)
  if (versions) {
    const v = (await db.query(`SELECT COALESCE(MAX(version),0)+1 AS next FROM worker_versions WHERE worker_id=$1`, [worker.id])).rows[0].next;
    await db.query(`INSERT INTO worker_versions (worker_id, version, code, config, wrangler_toml, message) VALUES ($1,$2,$3,$4,$5,$6)`,
      [worker.id, v, worker.code, JSON.stringify(config), worker.wrangler_toml || null, message || null]).catch(async (e) => {
        if (e.code === '42703') { await db.query(`ALTER TABLE worker_versions ADD COLUMN IF NOT EXISTS message TEXT`); }
        await db.query(`INSERT INTO worker_versions (worker_id, version, code, config, wrangler_toml, message) VALUES ($1,$2,$3,$4,$5,$6)`,
          [worker.id, v, worker.code, JSON.stringify(config), worker.wrangler_toml || null, message || null]).catch(() => {});
      });
    const stale = (await db.query(`SELECT id FROM worker_versions WHERE worker_id=$1 ORDER BY version DESC OFFSET 10`, [worker.id])).rows;
    for (const s of stale) await db.query(`DELETE FROM worker_versions WHERE id=$1`, [s.id]).catch(() => {});
  }

  // cron triggers (wrangler triggers.crons) — only after a successful deploy
  const crons = (config.triggers && Array.isArray(config.triggers.crons)) ? config.triggers.crons : [];
  await workerCrons.syncCrons(userId, worker, crons, result.lambdaArn).catch((e) => {
    log.warn('[workers] cron sync failed', { worker: worker.id, error: e.message });
  });

  return result;
}

const workerUrl = (w) => hostSvc.functionUrl(w);
const workerPublicUrl = (w) => hostSvc.publicUrl(w.public_hostname);

function shape(w, { full = false } = {}) {
  const config = typeof w.config === 'string' ? JSON.parse(w.config || '{}') : (w.config || {});
  const out = {
    id: w.id, name: w.name, slug: w.slug, status: w.status, last_error: w.last_error,
    invocations: w.invocations, created_at: w.created_at, updated_at: w.updated_at,
    url: workerUrl(w), public_url: workerPublicUrl(w),
    crons: (typeof w.crons === 'string' ? JSON.parse(w.crons || '[]') : w.crons) || [],
  };
  if (full) Object.assign(out, { code: w.code, config, wrangler_toml: w.wrangler_toml });
  return out;
}

// ─── List ─────────────────────────────────────────────────────────────────────
router.get('/', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  try {
    const r = await db.query(
      `SELECT * FROM user_workers WHERE user_id=$1 ORDER BY updated_at DESC`, [userId]);
    res.json({ workers: r.rows.map(w => shape(w)) });
  } catch (e) { sendError(res, e, 'workersRoutes'); }
});

// ─── Get one (with binding map) ──────────────────────────────────────────────
router.get('/:id', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  try {
    const r = await db.query(`SELECT * FROM user_workers WHERE id=$1 AND user_id=$2`, [req.params.id, userId]);
    if (!r.rows[0]) return res.status(404).json({ error: 'Worker not found' });
    const config = typeof r.rows[0].config === 'string' ? JSON.parse(r.rows[0].config) : (r.rows[0].config || {});
    res.json({ worker: shape(r.rows[0], { full: true }), bindingMap: workerRuntime.bindingMap(config) });
  } catch (e) { sendError(res, e, 'workersRoutes'); }
});

// ─── Create + deploy ──────────────────────────────────────────────────────────
router.post('/', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  const { name, code, config: configOrToml, wranglerToml, secrets } = req.body || {};
  if (!name || !code) return res.status(400).json({ error: 'name and code are required' });

  const itemLimit = require('../services/itemLimitService');
  try { await itemLimit.gate(userId, 'functions'); } catch (e) {
    if (e.code === 'ITEM_LIMIT_REACHED') return res.status(403).json({ error: e.message, code: e.code, limitInfo: e.limitInfo, unlock_url: '/api/billing/unlock-item' });
    throw e;
  }

  const config = parseConfig(configOrToml || wranglerToml);
  if (config.durable_objects) return res.status(422).json({ error: 'durable_objects are not supported on GenofX Workers yet' });

  const slug = String(config.name || name).toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50) || `worker-${Date.now().toString(36)}`;

  const existingHost = await db.query(
    `SELECT public_hostname FROM user_workers WHERE user_id=$1 AND slug=$2`, [userId, slug]
  ).catch(() => ({ rows: [] }));
  const publicHostname = existingHost.rows[0]?.public_hostname || await hostSvc.computePublicHostname(userId, slug);

  let worker;
  try {
    const ins = await db.query(
      `INSERT INTO user_workers (user_id, name, slug, code, config, wrangler_toml, status, public_hostname)
       VALUES ($1,$2,$3,$4,$5,$6,'deploying',$7)
       ON CONFLICT (user_id, slug) DO UPDATE SET code=$4, config=$5, wrangler_toml=$6, status='deploying', updated_at=NOW()
       RETURNING *`,
      [userId, name, slug, code, JSON.stringify(config), wranglerToml || (typeof configOrToml === 'string' ? configOrToml : null), publicHostname]
    );
    worker = ins.rows[0];
  } catch (e) {
    if (e.code === '23505') return res.status(409).json({ error: 'You already have a worker with this name' });
    return sendError(res, e, 'workersRoutes');
  }

  // optional inline secrets (also settable later via the secrets API, target worker:{id})
  if (secrets && typeof secrets === 'object') {
    const secretsService = require('../services/secretsService');
    for (const [key, value] of Object.entries(secrets)) {
      await secretsService.setSecret(userId, { key, value, targets: ['worker:' + worker.id] }).catch((e) =>
        log.warn('[workers] inline secret rejected', { worker: worker.id, key, error: e.message }));
    }
  }

  try {
    await deployWorker(userId, worker, { message: (req.body && req.body.message) || null });
    await meter.record(userId, 'functions', 'storage', Buffer.byteLength(code) / (1024 * 1024));
    worker = (await db.query(`SELECT * FROM user_workers WHERE id=$1`, [worker.id])).rows[0];
    res.status(201).json({ worker: shape(worker, { full: true }), bindingMap: workerRuntime.bindingMap(config), url: workerUrl(worker), public_url: workerPublicUrl(worker) });
  } catch (e) {
    await db.query(`UPDATE user_workers SET status='error', last_error=$2 WHERE id=$1`, [worker.id, String(e.message).slice(0, 500)]).catch(() => {});
    log.warn('[workers] deploy failed', { worker: worker.id, error: e.message });
    res.status(201).json({ worker: { ...shape(worker, { full: true }), status: 'error', last_error: e.message }, error: e.message });
  }
});

// ─── Update + redeploy ────────────────────────────────────────────────────────
router.put('/:id', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  const { code, config: configOrToml, wranglerToml, name } = req.body || {};
  try {
    const r = await db.query(`SELECT * FROM user_workers WHERE id=$1 AND user_id=$2`, [req.params.id, userId]);
    if (!r.rows[0]) return res.status(404).json({ error: 'Worker not found' });
    const w = r.rows[0];
    const newCode = code != null ? code : w.code;
    const newToml = wranglerToml != null ? wranglerToml : w.wrangler_toml;
    const config = configOrToml ? parseConfig(configOrToml) : (typeof w.config === 'string' ? JSON.parse(w.config) : w.config || {});
    if (config.durable_objects) return res.status(422).json({ error: 'durable_objects are not supported on GenofX Workers yet' });
    const upd = await db.query(
      `UPDATE user_workers SET code=$2, config=$3, wrangler_toml=$4, name=COALESCE($5,name), status='deploying', updated_at=NOW() WHERE id=$1 RETURNING *`,
      [w.id, newCode, JSON.stringify(config), newToml, name || null]
    );
    await deployWorker(userId, upd.rows[0], { message: (req.body && req.body.message) || null });
    const done = (await db.query(`SELECT * FROM user_workers WHERE id=$1`, [w.id])).rows[0];
    res.json({ worker: shape(done, { full: true }), bindingMap: workerRuntime.bindingMap(config) });
  } catch (e) { sendError(res, e, 'workersRoutes'); }
});

// ─── Logs (last invocations, from the shared invocation log) ──────────────────
router.get('/:id/logs', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  try {
    const own = await db.query(`SELECT id FROM user_workers WHERE id=$1 AND user_id=$2`, [req.params.id, userId]);
    if (!own.rows[0]) return res.status(404).json({ error: 'Worker not found' });
    const r = await db.query(
      `SELECT status, duration_ms, response_status, created_at FROM function_invocations
        WHERE function_id=$1 ORDER BY created_at DESC LIMIT 50`,
      [req.params.id]).catch(() => ({ rows: [] }));
    const rows = r.rows || [];
    res.json({
      invocations: rows,
      summary: {
        total_24h: rows.filter(x => Date.now() - new Date(x.created_at).getTime() < 86400000).length,
        errors_24h: rows.filter(x => x.status === 'error' && Date.now() - new Date(x.created_at).getTime() < 86400000).length,
        avg_duration_ms: rows.length ? Math.round(rows.reduce((a, x) => a + (x.duration_ms || 0), 0) / rows.length) : 0,
      },
    });
  } catch (e) { sendError(res, e, 'workersRoutes'); }
});

// ─── Versions (rollback point) ────────────────────────────────────────────────
router.get('/:id/versions', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  try {
    const own = await db.query(`SELECT id FROM user_workers WHERE id=$1 AND user_id=$2`, [req.params.id, userId]);
    if (!own.rows[0]) return res.status(404).json({ error: 'Worker not found' });
    const v = await db.query(
      `SELECT id, version, created_at, LENGTH(code) AS bytes, message, config FROM worker_versions WHERE worker_id=$1 ORDER BY version DESC LIMIT 20`,
      [req.params.id]);
    res.json({ versions: v.rows });
  } catch (e) { sendError(res, e, 'workersRoutes'); }
});

// POST /:id/versions/:v/activate — rollback/redeploy a stored version
router.post('/:id/versions/:v/activate', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  try {
    const own = await db.query(`SELECT * FROM user_workers WHERE id=$1 AND user_id=$2`, [req.params.id, userId]);
    if (!own.rows[0]) return res.status(404).json({ error: 'Worker not found' });
    const v = await db.query(`SELECT * FROM worker_versions WHERE worker_id=$1 AND version=$2`, [req.params.id, req.params.v]);
    if (!v.rows[0]) return res.status(404).json({ error: 'Version not found' });
    const snap = v.rows[0];
    await db.query(`UPDATE user_workers SET code=$2, config=$3, wrangler_toml=$4, status='deploying', updated_at=NOW() WHERE id=$1`,
      [req.params.id, snap.code, JSON.stringify(snap.config || {}), snap.wrangler_toml || null]);
    const w = (await db.query(`SELECT * FROM user_workers WHERE id=$1`, [req.params.id])).rows[0];
    await deployWorker(userId, w, { versions: false }); // rollback deploys the old code as a NEW version
    const done = (await db.query(`SELECT * FROM user_workers WHERE id=$1`, [req.params.id])).rows[0];
    res.json({ worker: shape(done, { full: true }), rolled_back_to: parseInt(req.params.v, 10) });
  } catch (e) { sendError(res, e, 'workersRoutes'); }
});

// ─── Delete ───────────────────────────────────────────────────────────────────
router.delete('/:id', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  try {
    const r = await db.query(`SELECT * FROM user_workers WHERE id=$1 AND user_id=$2`, [req.params.id, userId]);
    if (!r.rows[0]) return res.status(404).json({ error: 'Worker not found' });
    await workerCrons.removeAll(r.rows[0]).catch(() => {});
    await db.query(`UPDATE genofx_queues SET consumer_worker_id=NULL WHERE consumer_worker_id=$1 AND user_id=$2`, [req.params.id, userId]).catch(() => {});
    await lambdaDeploy.deleteFunction(req.params.id).catch(() => {});
    await db.query(`DELETE FROM worker_versions WHERE worker_id=$1`, [req.params.id]).catch(() => {});
    await db.query(`DELETE FROM user_workers WHERE id=$1`, [req.params.id]);
    res.json({ deleted: true });
  } catch (e) { sendError(res, e, 'workersRoutes'); }
});

module.exports = router;
