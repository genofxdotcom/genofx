/**
 * envApply - after a secret changes, push it to every LIVE program that reads that scope.
 *   function:<id>  -> that function                  (Lambda config update, seconds, no code redeploy)
 *   app:<id>       -> that hosted app                (env set + redeploy: containers read env at start)
 *   project:<id>   -> every function + app of the project
 *   account        -> every function + app of the user
 * Returns a per-program report; a failure on one never stops the others.
 */
'use strict';
const db = require('../config/db');
const { log } = require('../utils/logger');

async function targetsOf(userId, scope) {
  const [type, id] = String(scope === 'all' ? 'account' : scope).split(':');
  if (type === 'function') return [{ type: 'function', id }];
  if (type === 'site') return [];                       // static sites read env at BUILD time (next deploy)
  if (type === 'app') return [{ type: 'app', id }];
  if (type === 'project') {
    const r = await db.query(`SELECT resources FROM ai_projects WHERE id::text=$1 AND user_id::text=$2`, [id, String(userId)]);
    const res = (r.rows[0] && r.rows[0].resources) || [];
    return [...res.filter((x) => x && x.type === 'function' && x.id).map((x) => ({ type: 'function', id: String(x.id), name: x.name })),
      ...res.filter((x) => x && x.type === 'hosting' && x.id).map((x) => ({ type: 'app', id: String(x.id), name: x.name }))];
  }
  const fns = (await db.query(`SELECT id, name FROM user_functions WHERE user_id=$1 AND status='active' LIMIT 100`, [String(userId)])).rows;
  const apps = (await db.query(`SELECT id, name FROM hosting_apps WHERE user_id=$1 AND status NOT IN ('deleted','failed') LIMIT 50`, [String(userId)]).catch(() => ({ rows: [] }))).rows;
  return [...fns.map((f) => ({ type: 'function', id: String(f.id), name: f.name })), ...apps.map((a) => ({ type: 'app', id: String(a.id), name: a.name }))];
}

async function applyApp(userId, appId) {
  const a = (await db.query(`SELECT a.*, n.coolify_url, n.coolify_token FROM hosting_apps a LEFT JOIN hosting_nodes n ON n.id=a.node_id WHERE a.id::text=$1 AND a.user_id=$2`, [appId, String(userId)])).rows[0];
  if (!a || !a.coolify_app_uuid) return { applied: false, reason: 'not_deployed' };
  const env = await require('./secretsService').resolveEnvForApp(userId, a.id);
  const hosting = require('./hostingService'); const node = { coolify_url: a.coolify_url, coolify_token: a.coolify_token };
  await hosting.setEnvs(node, a.coolify_app_uuid, env);
  await hosting.deployApp(node, a.coolify_app_uuid);
  return { applied: true, redeploying: true, keys: Object.keys(env) };
}

async function applyScope(userId, scope) {
  const out = [];
  for (const t of await targetsOf(userId, scope)) {
    try {
      const r = t.type === 'function' ? await require('./lambdaDeployService').applyFunctionEnv(userId, t.id) : await applyApp(userId, t.id);
      out.push({ ...t, ...r });
    } catch (e) {
      log.warn('[envApply] failed', { scope, target: t, error: e.message });
      out.push({ ...t, applied: false, reason: e.message });
    }
  }
  return out;
}

module.exports = { applyScope, targetsOf };
