const { sendError } = require('../utils/sendError');
/**
 * secretsRoutes.js - the Env store (JWT). Mounted at /api/secrets.
 *   GET    /                 every secret + its access list (masked) + the resources you can grant
 *   GET    /?target=...      only secrets reaching that target (a resource's Env tab)
 *   POST   /                 create {key, value, targets?:[...], label?}  (targets default: ['all'])
 *   PUT    /:id              replace value {value, label?}
 *   PUT    /:id/access       replace access list {targets:[...]}  -> re-applied to affected live programs
 *   DELETE /:id              delete the secret everywhere
 *   (legacy: POST {key,value,app_id}, GET ?app_id=)
 */
const express = require('express');
const router = express.Router();
const { requireAuth } = require('../middleware/auth');
const db = require('../config/db');
const secrets = require('../services/secretsService');

router.use(requireAuth);
router.use((req, res, next) => { req.userId = req.user?.sub || req.user?.id; next(); });

/** Everything a secret can be granted to, with a readable label and the project it came from. */
async function resources(userId) {
  const uid = String(userId);
  const [fns, sites, apps, projects] = await Promise.all([
    db.query(`SELECT id, name, slug FROM user_functions WHERE user_id=$1 ORDER BY name`, [uid]).catch(() => ({ rows: [] })),
    db.query(`SELECT id, name, slug FROM user_sites WHERE user_id=$1 ORDER BY name`, [uid]).catch(() => ({ rows: [] })),
    db.query(`SELECT id, name, slug FROM hosting_apps WHERE user_id=$1 ORDER BY name`, [uid]).catch(() => ({ rows: [] })),
    db.query(`SELECT id, name, resources FROM ai_projects WHERE user_id::text=$1 AND COALESCE(status,'active')<>'deleted' ORDER BY updated_at DESC`, [uid]).catch(() => ({ rows: [] })),
  ]);
  const origin = {};
  for (const p of projects.rows) for (const r of p.resources || []) if (r && r.id) origin[`${r.type === 'hosting' ? 'app' : r.type === 'page' ? 'site' : r.type}:${r.id}`] = p.name;
  const mk = (type, r) => ({ target: `${type}:${r.id}`, type, name: r.name || r.slug, project: origin[`${type}:${r.id}`] || null });
  return [
    { target: 'all', type: 'all', name: 'All my resources', project: null },
    ...projects.rows.map((p) => ({ target: `project:${p.id}`, type: 'project', name: p.name, project: null })),
    ...fns.rows.map((r) => mk('function', r)), ...sites.rows.map((r) => mk('site', r)), ...apps.rows.map((r) => mk('app', r)),
  ];
}

const applyAll = async (userId, targets) => {
  const out = [];
  for (const t of [...new Set(targets)]) out.push(...await require('../services/envApply').applyScope(userId, t).catch(() => []));
  return out;
};

/** Secrets a Worker or function declares in its wrangler file (secrets_store_secrets) that have no value yet. They are
 *  listed as pending, so the owner sees what to set. Values are never shown. */
async function pendingFromWrangler(userId, list, names) {
  const db = require('../config/db');
  const setKeys = new Set();
  for (const s of list) for (const t of s.targets || []) setKeys.add(`${t}|${s.key}`);
  const fns = (await db.query(`SELECT id, name, wrangler_config FROM user_functions WHERE user_id=$1 AND wrangler_config IS NOT NULL`, [String(userId)]).catch(() => ({ rows: [] }))).rows;
  const sites = (await db.query(`SELECT id, name, wrangler_config FROM user_sites WHERE user_id=$1 AND wrangler_config IS NOT NULL`, [String(userId)]).catch(() => ({ rows: [] }))).rows;
  const rows = [...fns.map((r) => ({ ...r, kind: 'function' })), ...sites.map((r) => ({ ...r, kind: 'site' }))];
  const out = [];
  for (const r of rows) {
    let wc = r.wrangler_config; try { if (typeof wc === 'string') wc = JSON.parse(wc); } catch { continue; }
    const declared = (wc && wc.bindings && wc.bindings.secrets) || (wc && wc.secrets) || (wc && wc.secrets_store_secrets) || [];
    for (const d of declared) {
      if (!d.secret_name) continue;
      const target = `${r.kind}:${r.id}`;
      if (setKeys.has(`${target}|${d.secret_name}`)) continue;
      out.push({ id: null, key: d.secret_name, label: `wrangler: ${d.binding}`, masked: 'not set', targets: [target], pending: true,
        access: [names[target] || { target, type: r.kind, name: r.name, project: null }] });
    }
  }
  return out;
}

router.get('/', async (req, res) => {
  try {
    if (req.query.app_id) return res.json({ secrets: await secrets.listMasked(req.userId, req.query.app_id) });   // legacy
    const forTargets = req.query.target ? String(req.query.target).split(',') : null;
    const [list, res_] = await Promise.all([secrets.listSecrets(req.userId, { forTargets }), resources(req.userId)]);
    const names = Object.fromEntries(res_.map((r) => [r.target, r]));
    const pending = await pendingFromWrangler(req.userId, list, names);
    res.json({ secrets: [...list.map((s) => ({ ...s, access: s.targets.map((t) => names[t] || { target: t, type: t.split(':')[0], name: '(deleted resource)', project: null }) })), ...pending], resources: res_ });
  } catch (e) {
    if (e.code === '42P01') return res.json({ secrets: [], resources: [] });
    sendError(res, e, 'secretsRoutes');
  }
});

router.post('/', async (req, res) => {
  try {
    const targets = Array.isArray(req.body.targets) && req.body.targets.length ? req.body.targets : null;
    const out = await secrets.setSecret(req.userId, { key: req.body.key, value: req.body.value, targets, appId: req.body.app_id || null, label: req.body.label || null });
    out.applied = await applyAll(req.userId, out.targets || []);
    res.status(201).json(out);
  } catch (e) { res.status(e.status || 500).json({ error: e.message }); }
});

router.put('/:id', async (req, res) => {
  try {
    const out = await secrets.setSecret(req.userId, { id: req.params.id, value: req.body.value, label: req.body.label || null });
    out.applied = await applyAll(req.userId, out.targets || []);
    res.json(out);
  } catch (e) { res.status(e.status || 500).json({ error: e.message }); }
});

router.put('/:id/access', async (req, res) => {
  try {
    const out = await secrets.setAccess(req.userId, req.params.id, Array.isArray(req.body.targets) ? req.body.targets : []);
    out.applied = await applyAll(req.userId, out.changed);
    res.json(out);
  } catch (e) { res.status(e.status || 500).json({ error: e.message }); }
});

router.delete('/:id', async (req, res) => {
  try {
    const before = (await secrets.listSecrets(req.userId)).find((s) => String(s.id) === String(req.params.id));
    const ok = await secrets.deleteSecret(req.userId, req.params.id);
    if (!ok) return res.status(404).json({ error: 'Secret not found' });
    res.json({ deleted: true, applied: await applyAll(req.userId, before ? before.targets : []) });
  } catch (e) { sendError(res, e, 'secretsRoutes'); }
});

module.exports = router;
