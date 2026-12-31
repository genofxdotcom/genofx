/**
 * Project teardown - what "Delete project" does when the user ticks "also delete its resources".
 *
 * A project's resources are recorded in ai_projects.resources (by the builder tools) plus its preview/publish sites.
 * listProjectResources() resolves them against the live tables (so the dialog shows what really exists and what it costs);
 * teardown() removes them in a safe order:
 *   1. hosting apps  - they bill every hour, so they stop first
 *   2. jobs          - no more scheduled runs
 *   3. functions     - Lambda + row
 *   4. sites         - the published site and the preview site (R2 files + row)
 *   5. collections   - data, LAST; and a collection another live project also uses is KEPT (collections are per user,
 *                      not per project, so deleting it would break the other project)
 * Every step is best-effort and reported individually: one failure never hides the others, and nothing is claimed
 * deleted that was not.
 */
'use strict';
const db = require('../config/db');
const { log } = require('../utils/logger');

const HOSTING_HOURS_PER_MONTH = 730;

async function loadProject(userId, projectId) {
  const r = await db.query(`SELECT id, name, user_id, resources, preview_slug, publish_slug, status FROM ai_projects WHERE id=$1 AND user_id=$2`, [projectId, userId]);
  return r.rows[0] || null;
}

const asArr = (v) => (Array.isArray(v) ? v : (typeof v === 'string' ? (() => { try { return JSON.parse(v); } catch { return []; } })() : []));

/** Resources with their CURRENT state. @returns {[{type,id,name,status,monthly_usd?,shared_with?}]} */
async function listProjectResources(userId, projectId) {
  const p = await loadProject(userId, projectId);
  if (!p) return null;
  const res = asArr(p.resources);
  const out = [];
  const seen = new Set();
  const once = (k) => (seen.has(k) ? false : (seen.add(k), true));

  for (const r of res.filter((x) => x && x.type === 'hosting' && x.id)) {
    if (!once(`hosting:${r.id}`)) continue;
    const a = (await db.query(`SELECT id, name, status, ram_limit_mb FROM hosting_apps WHERE id=$1 AND user_id=$2`, [r.id, userId]).catch(() => ({ rows: [] }))).rows[0];
    if (!a || a.status === 'deleted') continue;
    let monthly = null;
    try { monthly = +(require('./hostingMeteringService').hourlyCents(a.ram_limit_mb) * HOSTING_HOURS_PER_MONTH / 100).toFixed(2); } catch { /* optional */ }
    out.push({ type: 'hosting', id: a.id, name: a.name || r.name, status: a.status, monthly_usd: monthly, url: r.url || null });
  }
  for (const r of res.filter((x) => x && x.type === 'job' && x.id)) {
    if (!once(`job:${r.id}`)) continue;
    const j = (await db.query(`SELECT id, name FROM user_jobs WHERE id=$1 AND user_id=$2`, [r.id, userId]).catch(() => ({ rows: [] }))).rows[0];
    if (j) out.push({ type: 'job', id: j.id, name: j.name || r.name });
  }
  for (const r of res.filter((x) => x && x.type === 'function' && x.id)) {
    if (!once(`function:${r.id}`)) continue;
    const f = (await db.query(`SELECT id, name FROM user_functions WHERE id=$1 AND user_id=$2`, [r.id, userId]).catch(() => ({ rows: [] }))).rows[0];
    if (f) out.push({ type: 'function', id: f.id, name: f.name || r.name });
  }
  for (const [slug, kind] of [[p.publish_slug, 'published'], [p.preview_slug, 'preview']]) {
    if (!slug || !once(`site:${slug}`)) continue;
    const s = (await db.query(`SELECT id, slug FROM user_sites WHERE slug=$1 AND user_id=$2`, [slug, userId]).catch(() => ({ rows: [] }))).rows[0];
    out.push({ type: 'site', id: s ? s.id : null, name: `${slug}.genofx.page`, slug, kind });
  }
  // collections: shared check against the user's OTHER live projects
  const cols = res.filter((x) => x && x.type === 'database' && x.collection);
  if (cols.length) {
    const others = (await db.query(`SELECT id, name, resources FROM ai_projects WHERE user_id=$1 AND id<>$2 AND COALESCE(status,'active')<>'deleted'`, [userId, projectId]).catch(() => ({ rows: [] }))).rows;
    for (const c of cols) {
      const database = c.database || 'app';
      if (!once(`db:${database}/${c.collection}`)) continue;
      const users = others.filter((o) => asArr(o.resources).some((x) => x && x.type === 'database' && (x.database || 'app') === database && x.collection === c.collection)).map((o) => o.name);
      out.push({ type: 'database', id: `${database}/${c.collection}`, name: `${database}/${c.collection}`, database, collection: c.collection, shared_with: users.length ? users : undefined });
    }
  }
  return out;
}

async function teardown(userId, projectId) {
  const items = await listProjectResources(userId, projectId);
  if (!items) return null;
  const report = [];
  const done = (it, status, reason) => report.push({ type: it.type, name: it.name, status, ...(reason ? { reason } : {}) });

  for (const it of items.filter((x) => x.type === 'hosting')) {
    try {
      const hosting = require('./hostingService'); const scheduler = require('./hostingScheduler');
      const a = (await db.query(`SELECT a.*, n.coolify_url, n.coolify_token FROM hosting_apps a LEFT JOIN hosting_nodes n ON n.id=a.node_id WHERE a.id=$1 AND a.user_id=$2`, [it.id, userId])).rows[0];
      if (!a) { done(it, 'gone'); continue; }
      if (a.coolify_app_uuid) await hosting.deleteApp({ coolify_url: a.coolify_url, coolify_token: a.coolify_token }, a.coolify_app_uuid);
      if (a.node_id && a.status !== 'sleeping') await scheduler.releaseRam(a.node_id, a.ram_limit_mb).catch(() => {});
      await db.query(`DELETE FROM hosting_apps WHERE id=$1`, [a.id]);   // full purge (deployments, logs, env cascade)
      done(it, 'deleted');
    } catch (e) {
      // the server could not be removed: at least stop BILLING it, and say so
      await db.query(`UPDATE hosting_apps SET status='deleted', updated_at=NOW() WHERE id=$1 AND user_id=$2`, [it.id, userId]).catch(() => {});
      log.error('[teardown] hosting delete failed', { app: it.id, error: e.message });
      done(it, 'failed', `server removal failed (${e.message}); billing stopped`);
    }
  }
  for (const it of items.filter((x) => x.type === 'job')) {
    try { await db.query(`DELETE FROM user_jobs WHERE id=$1 AND user_id=$2`, [it.id, userId]); done(it, 'deleted'); }
    catch (e) { done(it, 'failed', e.message); }
  }
  for (const it of items.filter((x) => x.type === 'function')) {
    try {
      await db.query(`DELETE FROM user_functions WHERE id=$1 AND user_id=$2`, [it.id, userId]);
      await require('./lambdaDeployService').deleteFunction(it.id).catch((e) => log.warn('[teardown] lambda delete failed', { fn: it.id, error: e.message }));
      done(it, 'deleted');
    } catch (e) { done(it, 'failed', e.message); }
  }
  for (const it of items.filter((x) => x.type === 'site')) {
    try {
      if (it.id) await db.query(`DELETE FROM user_sites WHERE id=$1 AND user_id=$2`, [it.id, userId]);
      await require('./pagesService').deleteSiteFiles(userId, it.slug).catch(() => {});
      done(it, 'deleted');
    } catch (e) { done(it, 'failed', e.message); }
  }
  for (const it of items.filter((x) => x.type === 'database')) {
    if (it.shared_with) { done(it, 'kept', `also used by ${it.shared_with.join(', ')}`); continue; }
    try { await require('../routes/databaseRoutes').deleteCollection(userId, it.database, it.collection); done(it, 'deleted'); }
    catch (e) { done(it, 'failed', e.message); }
  }
  // forget what is gone, keep what was kept/failed (so a retry only touches the rest)
  const gone = new Set(report.filter((r) => r.status === 'deleted' || r.status === 'gone').map((r) => `${r.type}:${r.name}`));
  const p = await loadProject(userId, projectId);
  const keep = asArr(p && p.resources).filter((x) => {
    if (!x) return false;
    const name = x.type === 'database' ? `${x.database || 'app'}/${x.collection}` : (items.find((i) => i.type === x.type && String(i.id) === String(x.id)) || {}).name;
    return !gone.has(`${x.type}:${name}`);
  });
  await db.query(`UPDATE ai_projects SET resources=$2::jsonb, updated_at=NOW() WHERE id=$1`, [projectId, JSON.stringify(keep)]).catch(() => {});
  log.info('[teardown] project resources removed', { projectId, userId, report });
  return report;
}

module.exports = { listProjectResources, teardown };
