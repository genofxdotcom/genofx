/**
 * secretsService.js - the Env store.
 *
 * MODEL (one idea, two views):
 *   a SECRET = one encrypted value with a name (KEY), optional label ("Stripe live").
 *   its ACCESS LIST = the resources that receive it as an env var:
 *       'all' (every resource you own) | 'project:<id>' | 'function:<id>' | 'site:<id>' | 'app:<id>'
 *   - Env store page:      every secret + its access list (edit access there).
 *   - A resource's Env tab: the secrets assigned to it (adding one there = a secret assigned to just that resource).
 *   - The same KEY may exist several times (STRIPE_KEY test + live) - but a resource can never receive the same KEY
 *     twice (enforced by a unique index), so what a program gets is never ambiguous.
 * WHAT A PROGRAM RECEIVES (most specific wins): all < its project < itself.
 *   Code never picks a source; it reads process.env.KEY. The platform injects at deploy / when access changes.
 * Values: AES-256-GCM at rest (utils/encrypt.js), write-only (API returns masked last-4). The AI never sees a value.
 */
const db = require('../config/db');
const { encrypt, decrypt } = require('../utils/encrypt');

const KEY_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
const RESERVED = /^(GENOFX_|AWS_|LAMBDA_|_HANDLER$|NODE_OPTIONS$|PATH$)/;
const TARGET_RE = /^(all|(project|function|site|app):[0-9a-f-]{36})$/i;
const TABLE = { project: 'ai_projects', function: 'user_functions', site: 'user_sites', app: 'hosting_apps', worker: 'user_workers' };

const mask = (v) => (v ? `${'•'.repeat(Math.min(8, Math.max(4, String(v).length - 4)))}${String(v).slice(-4)}` : '');
const err = (status, message) => Object.assign(new Error(message), { status });
const legacyToTarget = (scope) => (!scope || scope === 'account' ? 'all' : scope);

async function assertTarget(userId, target) {
  if (!TARGET_RE.test(target)) throw err(400, `Invalid target: ${target}`);
  if (target === 'all') return;
  const [type, id] = target.split(':');
  const r = await db.query(`SELECT 1 FROM ${TABLE[type]} WHERE id::text=$1 AND user_id::text=$2`, [id, String(userId)]);
  if (!r.rows[0]) throw err(404, `${type} not found`);
}

function validate(key, value) {
  const k = String(key || '').trim();
  if (!KEY_RE.test(k)) throw err(400, 'Secret key must be a valid env var name (letters, digits, underscore; not starting with a digit)');
  if (RESERVED.test(k)) throw err(400, `${k} is reserved by the platform`);
  if (value == null || value === '') throw err(400, 'Secret value is required');
  if (String(value).length > 16384) throw err(400, 'Secret value is too long (max 16 KB)');
  return k;
}

/**
 * Create or replace a secret.
 *  - with `id`: replace that secret's value (access unchanged)
 *  - with `targets` (or legacy `scope`/`appId`): the secret assigned to those targets. If one of the targets already
 *    receives this KEY, THAT secret's value is replaced (so "set X for this function" updates instead of conflicting).
 */
async function setSecret(userId, { id = null, key, value, targets = null, scope = null, appId = null, label = null }) {
  const uid = String(userId);
  if (id) validate('VALUE_ONLY', value); // replacing a value: the key is the secret's own
  const k = id ? null : validate(key, value);
  const enc = encrypt(String(value)); const last4 = String(value).slice(-4);
  if (id) {
    const r = await db.query(`UPDATE project_secrets SET value_encrypted=$3, last4=$4, label=COALESCE($5,label), updated_at=NOW() WHERE id::text=$1 AND user_id=$2 RETURNING id, key`, [String(id), uid, enc, last4, label]);
    if (!r.rows[0]) throw err(404, 'Secret not found');
    return { id: r.rows[0].id, key: r.rows[0].key, masked: mask(value), targets: await targetsOf(r.rows[0].id) };
  }
  const tg = (targets && targets.length ? targets : [legacyToTarget(scope || (appId ? `app:${appId}` : null))]).map(String);
  for (const t of tg) await assertTarget(uid, t);
  // a target that already receives this KEY -> update that secret (no duplicate for the same resource)
  const existing = await db.query(`SELECT secret_id FROM secret_assignments WHERE user_id=$1 AND key=$2 AND target = ANY($3::text[]) LIMIT 1`, [uid, k, tg]);
  if (existing.rows[0]) {
    const sid = existing.rows[0].secret_id;
    await db.query(`UPDATE project_secrets SET value_encrypted=$2, last4=$3, label=COALESCE($4,label), updated_at=NOW() WHERE id=$1`, [sid, enc, last4, label]);
    for (const t of tg) await assign(uid, sid, k, t);
    return { id: sid, key: k, masked: mask(value), targets: await targetsOf(sid), scope: tg[0] };
  }
  const primary = tg[0];
  const ins = await db.query(
    `INSERT INTO project_secrets (user_id, app_id, scope, key, value_encrypted, last4, label) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
    [uid, primary.startsWith('app:') ? primary.slice(4) : null, primary === 'all' ? 'account' : primary, k, enc, last4, label]);
  const sid = ins.rows[0].id;
  for (const t of tg) await assign(uid, sid, k, t);
  return { id: sid, key: k, masked: mask(value), targets: tg, scope: primary, app_id: primary.startsWith('app:') ? primary.slice(4) : null };
}

async function assign(uid, secretId, key, target) {
  try {
    await db.query(`INSERT INTO secret_assignments (secret_id, user_id, target, key) VALUES ($1,$2,$3,$4) ON CONFLICT (secret_id, target) DO NOTHING`, [secretId, uid, target, key]);
  } catch (e) {
    if (e.code === '23505') throw err(409, `${target === 'all' ? 'All resources' : target} already receives a ${key} from another secret. Remove that one first, or replace its value.`);
    throw e;
  }
}
async function targetsOf(secretId) {
  return (await db.query(`SELECT target FROM secret_assignments WHERE secret_id=$1 ORDER BY target`, [secretId])).rows.map((r) => r.target);
}

/** Replace a secret's access list. */
async function setAccess(userId, secretId, targets) {
  const uid = String(userId);
  const s = (await db.query(`SELECT id, key FROM project_secrets WHERE id::text=$1 AND user_id=$2`, [String(secretId), uid])).rows[0];
  if (!s) throw err(404, 'Secret not found');
  const tg = [...new Set((targets || []).map(String))];
  for (const t of tg) await assertTarget(uid, t);
  const before = await targetsOf(s.id);
  await db.query(`DELETE FROM secret_assignments WHERE secret_id=$1 AND NOT (target = ANY($2::text[]))`, [s.id, tg]);
  for (const t of tg) await assign(uid, s.id, s.key, t);
  return { id: s.id, key: s.key, targets: tg, changed: [...new Set([...before, ...tg])] };   // changed = targets to re-apply
}

/** Every secret of the user with its access list (masked). Optional filter: only secrets reaching `forTargets`. */
async function listSecrets(userId, { forTargets = null } = {}) {
  const uid = String(userId);
  const rows = (await db.query(
    `SELECT s.id, s.key, s.label, s.last4, s.created_at, s.updated_at, COALESCE(array_agg(a.target ORDER BY a.target) FILTER (WHERE a.target IS NOT NULL), '{}') targets
       FROM project_secrets s LEFT JOIN secret_assignments a ON a.secret_id = s.id
      WHERE s.user_id=$1 GROUP BY s.id ORDER BY s.key, s.created_at`, [uid])).rows;
  const out = rows.map((r) => ({ id: r.id, key: r.key, label: r.label, masked: `••••${r.last4 || ''}`, targets: r.targets, created_at: r.created_at, updated_at: r.updated_at }));
  return forTargets ? out.filter((r) => r.targets.some((t) => forTargets.includes(t))) : out;
}

/** Back-compat shape used by older callers: [{id,key,masked,scope,scope_ref,app_id}] for the given scopes. */
async function listMasked(userId, scopesOrAppId = null) {
  let scopes = null;
  if (Array.isArray(scopesOrAppId)) scopes = scopesOrAppId.map(legacyToTarget);
  else if (scopesOrAppId) scopes = ['all', `app:${scopesOrAppId}`, `project:${scopesOrAppId}`];
  const all = await listSecrets(userId);
  const out = [];
  for (const s of all) for (const t of s.targets) {
    if (scopes && !scopes.includes(t)) continue;
    const ref = t === 'all' ? 'account' : t;
    out.push({ id: s.id, key: s.key, masked: s.masked, scope: ref.split(':')[0], scope_ref: ref, app_id: t.startsWith('app:') ? t.slice(4) : null, created_at: s.created_at, updated_at: s.updated_at });
  }
  return out;
}

async function deleteSecret(userId, id) {
  const r = await db.query(`DELETE FROM project_secrets WHERE id::text=$1 AND user_id=$2 RETURNING id`, [String(id), String(userId)]);
  return !!r.rows[0];
}
/** Remove KEY from one target (resource Env tab "Remove"). Deletes the secret if that was its only target. */
async function deleteByKey(userId, scope, key) {
  const uid = String(userId); const t = legacyToTarget(scope);
  const a = (await db.query(`DELETE FROM secret_assignments WHERE user_id=$1 AND target=$2 AND key=$3 RETURNING secret_id`, [uid, t, key])).rows[0];
  if (!a) return false;
  await db.query(`DELETE FROM project_secrets s WHERE s.id=$1 AND NOT EXISTS (SELECT 1 FROM secret_assignments x WHERE x.secret_id=s.id)`, [a.secret_id]);
  return true;
}

/**
 * THE decrypt path. `chain` general -> specific (e.g. ['all','project:p','function:f']); later wins.
 * @returns {{env:{KEY:value}, sources:{KEY:target}}}
 */
async function resolveEnv(userId, chain) {
  const tg = chain.map(legacyToTarget);
  const r = await db.query(
    `SELECT a.target, s.key, s.value_encrypted FROM secret_assignments a JOIN project_secrets s ON s.id=a.secret_id
      WHERE a.user_id=$1 AND a.target = ANY($2::text[])`, [String(userId), tg]).catch(() => ({ rows: [] }));
  const env = {}; const sources = {};
  for (const t of tg) for (const row of r.rows.filter((x) => x.target === t)) {
    try { env[row.key] = decrypt(row.value_encrypted); sources[row.key] = t; } catch { /* undecryptable: skip */ }
  }
  return { env, sources };
}

async function projectsOf(userId, resType, id) {
  const r = await db.query(
    `SELECT id FROM ai_projects WHERE user_id::text=$1 AND COALESCE(status,'active')<>'deleted'
       AND EXISTS (SELECT 1 FROM jsonb_array_elements(COALESCE(resources,'[]'::jsonb)) e WHERE e->>'type'=$2 AND e->>'id'=$3)`,
    [String(userId), resType, String(id)]).catch(() => ({ rows: [] }));
  return r.rows.map((x) => `project:${x.id}`);
}
const RES_TYPE = { function: 'function', app: 'hosting', site: 'page' };
/** Chain of a resource: all < its project(s) < itself. type: function | app | site */
async function scopesFor(userId, type, id) {
  return ['all', ...(await projectsOf(userId, RES_TYPE[type] || type, id)), `${type}:${id}`];
}
async function resolveEnvForFunction(userId, functionId) { return resolveEnv(userId, await scopesFor(userId, 'function', functionId)); }
async function resolveEnvForWorker(userId, workerId) { return resolveEnv(userId, await scopesFor(userId, 'worker', workerId)); }
async function resolveEnvForApp(userId, appId = null) { return (await resolveEnv(userId, appId ? await scopesFor(userId, 'app', appId) : ['all'])).env; }
async function resolveEnvForSite(userId, siteId) { return resolveEnv(userId, await scopesFor(userId, 'site', siteId)); }

module.exports = {
  resolveEnvForWorker, setSecret, setAccess, listSecrets, listMasked, deleteSecret, deleteByKey, resolveEnv, resolveEnvForFunction, resolveEnvForApp, resolveEnvForSite, scopesFor, mask, KEY_RE, RESERVED, legacyToTarget };
