/**
 * Hosting Deployment Reconciler
 *
 * Coolify owns the real deployment lifecycle; our DB only has a row per deployment we
 * triggered. This service keeps them in sync so the UI can show:
 *   - live app status (red / yellow-spinning / green)
 *   - a 4-stage timeline: Initializing → Cloning → Building → Deploying
 *   - the REAL build log (not just container stdout)
 *
 * How it learns the truth (verified against a live Coolify node):
 *   GET /deployments/applications/{appUuid} lists the app's real deployments, each with
 *   { deployment_uuid, status, created_at, finished_at, logs }. `logs` is a JSON string of
 *   entries { output, timestamp, hidden, ... }; ~99% are hidden debug noise, the visible
 *   ones are the meaningful milestones ("Pulling latest images…", "Rolling update started").
 *   NOTE: the uuid returned by POST /deploy is NOT reliable — when a deployment is already
 *   queued (instant_deploy at create time) Coolify returns a phantom uuid that 404s forever.
 *   So we never trust it; we link our rows to Coolify deployments by time proximity.
 *
 * Called on-read (time-boxed by the route) and by a background sweep. Never throws.
 */
const db = require('../config/db');
const { log } = require('../utils/logger');
const hosting = require('./hostingService');
const health = require('./hostingHealthService');

const STAGE_KEYS = ['initializing', 'cloning', 'building', 'deploying'];
const LOG_CAP = 150000; // chars persisted per deployment

// ── Log parsing ──────────────────────────────────────────────────────────────
function parseCoolifyLogs(raw) {
  let arr = null;
  if (Array.isArray(raw)) arr = raw;
  else { try { arr = JSON.parse(raw); } catch { /* plain text */ } }
  if (!Array.isArray(arr)) return { visible: raw ? [{ ts: null, text: String(raw) }] : [], hidden: [] };
  const visible = [], hidden = [];
  for (const e of arr) {
    const text = String(e?.output ?? '').replace(/\s+$/g, '');
    if (!text.trim()) continue;
    const item = { ts: e.timestamp || null, text };
    (e.hidden ? hidden : visible).push(item);
  }
  return { visible, hidden };
}

function fmtLine(l) {
  const t = l.ts ? new Date(l.ts) : null;
  const hhmmss = t && !isNaN(t) ? t.toISOString().slice(11, 19) : '';
  return hhmmss ? `[${hhmmss}] ${l.text}` : l.text;
}

// Stage markers found in visible log lines (git builds, nixpacks, dockerfile, image pulls).
const MARK = {
  cloning: /^Importing |Pulling latest images|Pulling image|Cloning|git clone|Fetching/i,
  building: /Building docker image started|Generating nixpacks|nixpacks|Generating (?:Dockerfile|build)|Starting build|Building (?:docker )?image|Running build/i,
  deploying: /Rolling update started|Starting new container|New container started|Removing old containers|Rolling update completed|Starting container|Container .* started/i,
};
const DONE = /Rolling update completed|Deployment completed|Deployment finished/i;

const toMs = (s) => { const t = s ? Date.parse(s) : NaN; return isNaN(t) ? null : t; };

/**
 * Build the 4-stage timeline.
 * @returns [{ key, status:'done'|'active'|'pending'|'skipped'|'failed', started_at, duration_ms }]
 */
function computeStages({ visible, createdAt, endedAt, state, isImage }) {
  const t0 = toMs(createdAt);
  const first = (re, minTs = -Infinity) => {
    const l = visible.find(x => x.ts && re.test(x.text) && (toMs(x.ts) ?? 0) >= minTs);
    return l ? toMs(l.ts) : null;
  };
  const tClone = first(MARK.cloning);
  const tBuild = first(MARK.building);
  // Image deploys log "Rolling update started" BEFORE "Pulling latest images", so a deploy
  // marker only counts if it comes after the clone/build markers.
  const gate = Math.max(tClone ?? -Infinity, tBuild ?? -Infinity);
  const tDeploy = first(MARK.deploying, gate);
  const now = endedAt ? toMs(endedAt) : Date.now();
  const starts = {
    initializing: t0,
    cloning: tClone,
    building: tBuild,
    deploying: tDeploy,
  };
  // An image deploy never builds; a deploy that jumped straight to "deploying" skipped earlier stages.
  const started = STAGE_KEYS.filter(k => starts[k] != null);
  const lastStarted = started.length ? started[started.length - 1] : 'initializing';
  const terminal = state === 'success' || state === 'failed' || state === 'cancelled';

  const out = STAGE_KEYS.map((key) => {
    const s = starts[key];
    // end of this stage = start of the next stage that actually started, else overall end/now
    const later = STAGE_KEYS.slice(STAGE_KEYS.indexOf(key) + 1).map(k => starts[k]).filter(v => v != null);
    const end = later.length ? Math.min(...later) : (terminal ? now : null);
    let status;
    if (s == null) {
      if (state === 'success') status = (key === 'building' || key === 'cloning') ? 'skipped' : 'done';
      else status = STAGE_KEYS.indexOf(key) < STAGE_KEYS.indexOf(lastStarted) ? 'skipped' : 'pending';
    } else if (key === lastStarted && !terminal) status = 'active';
    else if (key === lastStarted && state === 'failed') status = 'failed';
    else if (key === lastStarted && state === 'cancelled') status = 'failed';
    else status = 'done';
    const dur = s != null ? Math.max(0, (end ?? now) - s) : 0;
    return { key, status, started_at: s != null ? new Date(s).toISOString() : null, duration_ms: s != null ? dur : 0 };
  });
  // Image deploys: "building" is legitimately skipped even if the log mentions nixpacks nowhere.
  if (isImage) { const b = out.find(x => x.key === 'building'); if (b && b.status !== 'failed') { b.status = 'skipped'; b.duration_ms = 0; } }
  return out;
}

function activeLabel(stages, isImage, state) {
  if (state === 'success') return 'Live';
  if (state === 'failed') return 'Failed';
  if (state === 'cancelled') return 'Cancelled';
  const a = stages.find(s => s.status === 'active');
  if (!a) return 'Initializing';
  if (a.key === 'cloning') return isImage ? 'Pulling image' : 'Cloning repository';
  return { initializing: 'Initializing', building: 'Building', deploying: 'Deploying' }[a.key] || 'Deploying';
}

function mapStatus(s) {
  const v = String(s || '').toLowerCase();
  if (v.includes('finish') || v === 'success') return 'success';
  if (v.includes('cancel')) return 'cancelled';
  if (v.includes('fail') || v === 'error') return 'failed';
  if (v.includes('queue')) return 'queued';
  return 'building'; // in_progress
}

function lastErrorLine(text) {
  const lines = String(text || '').split('\n').map(l => l.trim()).filter(Boolean);
  const hit = [...lines].reverse().find(l => /error|failed|cannot|denied|no such|exit code [1-9]|not found|timeout/i.test(l));
  return (hit || lines[lines.length - 1] || '').slice(0, 500) || null;
}

function buildLogText(parsed, state) {
  let text = parsed.visible.map(fmtLine).join('\n');
  if (state === 'failed' && parsed.hidden.length) {
    text += '\n\n--- last debug output ---\n' + parsed.hidden.slice(-60).map(fmtLine).join('\n');
  }
  return text.length > LOG_CAP ? '…(truncated)\n' + text.slice(-LOG_CAP) : text;
}

function normalizeLogs(logs) {
  if (!logs) return '';
  if (typeof logs === 'string') {
    try { const p = JSON.parse(logs); if (Array.isArray(p)) return p.map(l => l.output || l.line || l.message || String(l)).join('\n'); } catch { /* plain */ }
    return logs;
  }
  if (Array.isArray(logs)) return logs.map(l => l.output || l.line || l.message || String(l)).join('\n');
  return String(logs);
}

const coolifyNode = (app) => ({ coolify_url: app.coolify_url, coolify_token: app.coolify_token });
const TRANSITIONAL = ['provisioning', 'building', 'deploying', 'queued', 'migrating'];

/**
 * Reconcile one app (row must include coolify_url + coolify_token from the node join).
 * @returns { status, activity, deployment, stages }
 */
async function reconcileApp(app, opts = {}) {
  // ZOMBIE guard: no Coolify uuid after the grace window ⇒ provisioning never succeeded.
  if (!app?.coolify_app_uuid && ['provisioning', 'building'].includes(app?.status)) {
    const ageMs = app.created_at ? Date.now() - new Date(app.created_at).getTime() : Infinity;
    if (ageMs > 180000) {
      try {
        await db.query(
          `UPDATE hosting_apps SET status='failed', status_checked_at=NOW(), updated_at=NOW(),
             last_error=COALESCE(last_error,'Provisioning did not complete (no container was created). Please redeploy.')
           WHERE id=$1 AND coolify_app_uuid IS NULL AND status IN ('provisioning','building')`, [app.id]);
      } catch { /* best-effort */ }
      return { status: 'failed', activity: 'Failed', deployment: null, stages: null };
    }
    return { status: app.status, activity: 'Initializing', deployment: null, stages: null };
  }
  if (!app || !app.coolify_app_uuid || !app.coolify_url) {
    return { status: app?.status, activity: null, deployment: null, stages: null };
  }

  // Heavy path (lists Coolify deployments, ~1-3s under build load) is throttled on-read; the
  // 15s background sweep keeps state fresh. The throttled path serves the PERSISTED stages/phase
  // so the UI's progress bar never flickers off between refreshes.
  const THROTTLE_MS = 6000;
  if (!opts.force && app.status_checked_at && Date.now() - new Date(app.status_checked_at).getTime() < THROTTLE_MS) {
    let phase = null, stages = null, dep = null;
    try {
      const r = (await db.query(`SELECT id, status, phase, stages FROM hosting_deployments WHERE app_id=$1 ORDER BY created_at DESC LIMIT 1`, [app.id])).rows[0];
      if (r) { phase = r.phase; stages = r.stages; dep = { id: r.id, status: r.status, phase: r.phase, stages: r.stages }; }
    } catch { /* ignore */ }
    return { status: app.status, activity: phase, deployment: dep, stages, cached: true };
  }
  if (!['provisioning', 'building', 'deploying', 'queued', 'migrating', 'running', 'unhealthy', 'crashed'].includes(app.status)) {
    return { status: app.status, activity: null, deployment: null, stages: null };
  }

  const node = coolifyNode(app);
  const isImage = app.source_type === 'docker';
  // Compose stacks: coolify_app_uuid is a SERVICE uuid, not an application. Coolify's
  // /applications endpoints 404 on it, which made the reconciler mark every compose
  // app 'failed' after 5 minutes ("Deployment record was not found on the build host")
  // while the container was running fine. Handle services via the /services endpoints.
  const isCompose = app.build_pack === 'compose';
  if (isCompose) return reconcileComposeApp(app, node, opts);

  const node2 = node; // (readability: keep original flow below unchanged)


  // 2) Docker-native deployment resolution (the DB IS the deploy record now —
  //    deployApp writes status/phase/stages synchronously; no build-host linking).
  const rows = [];
  try {
    rows.push(...(await db.query(
      "SELECT id, status, phase, stages, logs IS NOT NULL AND logs<>'' AS has_logs, created_at, error FROM hosting_deployments WHERE app_id=$1 ORDER BY created_at DESC LIMIT 12",
      [app.id])).rows);
  } catch (e) { if (e.code === '42P01') return { status: app.status, activity: null, deployment: null, stages: null }; }
  const latest = rows[0] || null;
  let latestOut = latest ? { id: latest.id, status: latest.status, phase: latest.phase, stages: latest.stages, build_seconds: null } : null;

  // Resolve stale inflight rows the old engine could leave behind (process died mid-deploy):
  // container running ⇒ success, container gone ⇒ failed.
  for (const row of rows) {
    if (!['queued', 'building'].includes(row.status)) continue;
    const age = Date.now() - new Date(row.created_at).getTime();
    if (age < 5 * 60 * 1000) continue;
    let containerState = 'unknown';
    try { const a = await hosting.getApp(node, app.coolify_app_uuid); containerState = hosting.normalizeAppStatus(a?.status); } catch {}
    const st = containerState === 'running' ? 'success' : 'failed';
    await db.query(
      "UPDATE hosting_deployments SET status=$2, phase=$3, completed_at=COALESCE(completed_at,NOW()), reconciled_at=NOW(), error=$4 WHERE id=$1",
      [row.id, st, st === 'success' ? 'Live' : 'Failed', st === 'failed' ? 'Deployment did not complete (no container was created).' : null]
    ).catch(() => {});
    if (row.id === latest?.id) latestOut = { ...latestOut, status: st, phase: st === 'success' ? 'Live' : 'Failed' };
  }

  // 3) Decide the app status from the latest deployment + container health.
  let appRaw = null;
  try { const a = await hosting.getApp(node, app.coolify_app_uuid); appRaw = a?.status || a?.data?.status || null; }
  catch (e) { log.warn('[reconciler] getApp failed', { app: app.id, error: e.message }); }
  let container = hosting.normalizeAppStatus(appRaw);
  // exited + we did NOT put it to sleep = it crashed (the deploy "succeeded" = the container started, then died)
  if (container === 'exited') container = app.sleeps_at && app.status === 'sleeping' ? 'sleeping' : 'crashed';

  let newStatus = app.status;
  const lstate = latestOut?.status || latest?.status || null;
  if (lstate === 'queued' || lstate === 'building') newStatus = 'building';
  else if (lstate === 'failed') newStatus = 'failed';
  else if (['unhealthy', 'crashed'].includes(app.status) && (lstate === 'success' || !lstate)) newStatus = app.status; // only the health check can clear this
  else if (container === 'crashed' && (lstate === 'success' || !lstate)) newStatus = 'crashed';
  else if (lstate === 'success' || (!lstate && container === 'running')) {
    newStatus = container === 'failed' ? 'failed' : 'running';
    // If the app was previously failed/crashed, it had its RAM released. Re-commit now that it is actually running.
    if (['failed','crashed'].includes(app.status) && newStatus === 'running' && app.node_id) {
      require('./hostingScheduler').commitRam(app.node_id, app.ram_limit_mb).catch(() => {});
    }
  }
  else if (TRANSITIONAL.includes(app.status)) newStatus = container === 'running' ? 'running' : 'building';
  if (app.status === 'running' && container === 'sleeping' && lstate === 'success') newStatus = 'sleeping';

  // Failed/crashed apps release their RAM commit (the container is not consuming it).
  // Before: failed apps held RAM forever and eventually filled the whole node ("no capacity").
  if (['failed','crashed'].includes(newStatus) && !['failed','crashed','sleeping'].includes(app.status) && app.node_id && newStatus !== app.status) {
    require('./hostingScheduler').releaseRam(app.node_id, app.ram_limit_mb).catch(() => {});
  }

  // Container 'running' ≠ visitors get a page. Probe the live URL, diagnose, auto-fix what is safe.
  let healthOut = null;
  if (opts.health && app.domain && ['running', 'unhealthy', 'crashed'].includes(newStatus)) {
    try {
      const hc = await health.checkApp({ ...app, status: newStatus }, appRaw);
      newStatus = hc.status; healthOut = hc.health;
    } catch (e) { log.warn('[reconciler] health check failed', { app: app.id, error: e.message }); }
  }

  const activity = latestOut?.phase
    || (newStatus === 'running' ? 'Live' : newStatus === 'failed' ? 'Failed' : (TRANSITIONAL.includes(newStatus) ? 'Initializing' : null));

  try {
    if (healthOut) {
      const bad = healthOut.diagnosis && !healthOut.ok;
      await db.query(
        `UPDATE hosting_apps SET status=$2, health=$3::jsonb, health_checked_at=NOW(), status_checked_at=NOW(), updated_at=NOW(),
           last_error=CASE WHEN $4::text IS NOT NULL THEN $4 WHEN $2='running' THEN NULL ELSE last_error END WHERE id=$1`,
        [app.id, newStatus, JSON.stringify(healthOut), bad ? String(healthOut.diagnosis.title).slice(0, 300) : null]);
    } else if (newStatus !== app.status) {
      await db.query(`UPDATE hosting_apps SET status=$2, status_checked_at=NOW(), updated_at=NOW() WHERE id=$1`, [app.id, newStatus]);
    } else {
      await db.query(`UPDATE hosting_apps SET status_checked_at=NOW() WHERE id=$1`, [app.id]);
    }
  } catch (e) { if (e.code !== '42P01') log.warn('[reconciler] status update failed', { app: app.id, error: e.message }); }

  return { status: newStatus, activity, deployment: latestOut, stages: latestOut?.stages || (latest?.stages || null) };
}

/** Background sweep: reconcile every app in a transitional state. */
async function sweepTransitional(limit = 25) {
  let apps = [];
  try {
    apps = (await db.query(
      `SELECT a.*, n.coolify_url, n.coolify_token
       FROM hosting_apps a JOIN hosting_nodes n ON n.id=a.node_id
       WHERE a.status IN ('provisioning','building','deploying','queued','migrating')
       ORDER BY a.updated_at ASC LIMIT $1`, [limit])).rows;
  } catch (e) {
    if (e.code !== '42P01') log.warn('[reconciler] sweep query failed', { error: e.message });
    return { reconciled: 0 };
  }
  let n = 0;
  for (const app of apps) { try { await reconcileApp(app, { force: true }); n++; } catch { /* keep going */ } }
  return { reconciled: n };
}

/** Slower sweep for apps that are already live: catches crash loops / 502s nobody is watching. */
async function sweepHealth(limit = 6) {
  let apps = [];
  try {
    apps = (await db.query(
      `SELECT a.*, n.coolify_url, n.coolify_token
       FROM hosting_apps a JOIN hosting_nodes n ON n.id=a.node_id
       WHERE a.status IN ('running','unhealthy','crashed') AND a.coolify_app_uuid IS NOT NULL
         AND (a.health_checked_at IS NULL OR a.health_checked_at < NOW() - INTERVAL '2 minutes')
       ORDER BY a.health_checked_at ASC NULLS FIRST LIMIT $1`, [limit])).rows;
  } catch (e) { if (e.code !== '42P01') log.warn('[reconciler] health sweep query failed', { error: e.message }); return { checked: 0 }; }
  let n = 0;
  for (const app of apps) { try { await reconcileApp(app, { force: true, health: true }); n++; } catch { /* keep going */ } }
  return { checked: n };
}

/**
 * Compose-stack reconcile. The stack's status comes from GET /services/{uuid} (same
 * 'running:unknown' format as applications, so normalizeAppStatus works). There are no
 * per-application Coolify deployment records for services, so we resolve OUR latest
 * deployment row directly from the container state — never "not found on build host".
 */
async function reconcileComposeApp(app, node, opts = {}) {
  let containerRaw = null;
  try {
    const svc = await hosting._coolify(node, 'GET', `/services/${app.coolify_app_uuid}`);
    containerRaw = svc?.status || null;
    // Prefer the application container's status when present (per-service-app view).
    const apps = Array.isArray(svc?.applications) ? svc.applications : [];
    const appInSvc = apps.find(a => a.name === 'app') || apps[0];
    if (appInSvc?.status) containerRaw = appInSvc.status;
  } catch (e) { log.warn('[reconciler] compose service fetch failed', { app: app.id, error: e.message }); }
  let container = hosting.normalizeAppStatus(containerRaw);
  if (container === 'exited') container = app.sleeps_at && app.status === 'sleeping' ? 'sleeping' : 'crashed';

  // Resolve our latest deployment row from the container state (compose has no Coolify deployment records).
  let latest = null;
  try { latest = (await db.query(`SELECT id, status FROM hosting_deployments WHERE app_id=$1 ORDER BY created_at DESC LIMIT 1`, [app.id])).rows[0] || null; } catch { }
  let latestOut = null;
  if (latest && ['queued','building'].includes(latest.status)) {
    if (container === 'running' || container === 'crashed') {
      const st = container === 'running' ? 'success' : 'failed';
      await db.query(
        `UPDATE hosting_deployments SET status=$2, phase=$3, completed_at=COALESCE(completed_at,NOW()), reconciled_at=NOW() WHERE id=$1`,
        [latest.id, st, container === 'running' ? 'Live' : 'Failed']
      ).catch(() => {});
      latestOut = { id: latest.id, status: st, phase: container === 'running' ? 'Live' : 'Failed' };
    }
  }

  let newStatus = app.status;
  if (container === 'running') {
    newStatus = 'running';
    if (['failed','crashed'].includes(app.status) && app.node_id) require('./hostingScheduler').commitRam(app.node_id, app.ram_limit_mb).catch(() => {});
  }
  else if (container === 'crashed' && ['failed','crashed','running','unhealthy'].includes(app.status)) newStatus = 'crashed';
  // Compose too: failed/crashed releases the RAM commit.
  if (['failed','crashed'].includes(newStatus) && !['failed','crashed','sleeping'].includes(app.status) && app.node_id && newStatus !== app.status) {
    require('./hostingScheduler').releaseRam(app.node_id, app.ram_limit_mb).catch(() => {});
  }
  else if (container === 'sleeping' && app.status === 'running') newStatus = 'sleeping';
  else if (['provisioning','building','deploying','queued','migrating'].includes(app.status)) newStatus = container === 'crashed' ? 'crashed' : 'building';

  // Health probe for compose: same checkApp (it only probes the URL; compose logs are read
  // separately by the logs action).
  let healthOut = null;
  if (opts.health && app.domain && ['running','unhealthy','crashed'].includes(newStatus)) {
    try {
      const hc = await health.checkApp({ ...app, status: newStatus, build_pack: 'compose' }, containerRaw);
      newStatus = hc.status; healthOut = hc.health;
    } catch (e) { log.warn('[reconciler] compose health check failed', { app: app.id, error: e.message }); }
  }

  const activity = latestOut?.phase
    || (newStatus === 'running' ? 'Live' : newStatus === 'failed' ? 'Failed' : (TRANSITIONAL.includes(newStatus) ? 'Initializing' : null));

  try {
    if (healthOut) {
      const bad = healthOut.diagnosis && !healthOut.ok;
      await db.query(
        `UPDATE hosting_apps SET status=$2, health=$3::jsonb, health_checked_at=NOW(), status_checked_at=NOW(), updated_at=NOW(),
           last_error=CASE WHEN $4::text IS NOT NULL THEN $4 WHEN $2='running' THEN NULL ELSE last_error END WHERE id=$1`,
        [app.id, newStatus, JSON.stringify(healthOut), bad ? String(healthOut.diagnosis.title).slice(0, 300) : null]);
    } else if (newStatus !== app.status) {
      await db.query(`UPDATE hosting_apps SET status=$2, status_checked_at=NOW(), updated_at=NOW() WHERE id=$1`, [app.id, newStatus]);
    } else {
      await db.query(`UPDATE hosting_apps SET status_checked_at=NOW() WHERE id=$1`, [app.id]);
    }
  } catch (e) { if (e.code !== '42P01') log.warn('[reconciler] compose status update failed', { app: app.id, error: e.message }); }

  return { status: newStatus, activity, deployment: latestOut, stages: latestOut?.stages || null };
}

// Back-compat export (older callers).
function derivePhase(depStatus) { return activeLabel([], false, mapStatus(depStatus)); }

module.exports = { reconcileApp, sweepTransitional, sweepHealth, derivePhase, normalizeLogs, parseCoolifyLogs, computeStages };
