/**
 * hostingHealthService — answers "is this app actually serving traffic, and if not, why?"
 *
 * Coolify reporting a container as "running" says nothing about whether visitors get a page.
 * A crash-looping container, a wrong port or an app bound to 127.0.0.1 all look "running" or
 * "building" but serve 502/503. This service:
 *   1. probes the live URL (what a visitor gets),
 *   2. reads container state + recent logs,
 *   3. matches known failure signatures → a plain-language diagnosis + suggested fix,
 *   4. applies the SAFE fixes automatically (once per deploy): correct the exposed port from what
 *      the app logs say it listens on, and force binding to 0.0.0.0 when it bound to localhost.
 * Everything else (missing DB / env, out of memory, wrong architecture…) is diagnosed clearly and
 * surfaced to the user instead of silently showing a red 502.
 */
const https = require('https');
const db = require('../config/db');
const { log } = require('../utils/logger');
const hosting = require('./hostingService');

const GRACE_MS = 75 * 1000;          // don't judge an app that only just (re)started
const ALIVE = (s) => s > 0 && s < 500; // any real HTTP answer from the app (even 401/404) means it is serving

function probe(host, timeoutMs = 8000) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const req = https.get({ host, path: '/', timeout: timeoutMs, rejectUnauthorized: false, headers: { 'User-Agent': 'GenofX-HealthCheck/1.0' } }, (res) => {
      res.resume();
      res.on('end', () => resolve({ status: res.statusCode, ms: Date.now() - t0 }));
    });
    req.on('error', (e) => resolve({ status: 0, ms: Date.now() - t0, err: e.code || e.message }));
    req.on('timeout', () => { req.destroy(); resolve({ status: 0, ms: Date.now() - t0, err: 'timeout' }); });
  });
}

// ── Failure signatures, most specific first ────────────────────────────────────────────────
// fix.type: set_port | set_host_env (auto)   add_database | add_env | increase_ram | change_image | check_start_command (user)
const SIGNATURES = [
  { code: 'wrong_architecture', re: /exec format error|no matching manifest for linux\/arm64|does not match the detected host platform|image with reference .* was found but does not match the specified platform/i,
    title: 'This image does not support our ARM servers', detail: 'The Docker image was built only for x86 (amd64). Our hosts run ARM64, so the container cannot start. Use an image/tag that publishes a linux/arm64 build.', fix: { type: 'change_image', label: 'Choose a different image or tag' } },
  { code: 'out_of_memory', re: /OOMKilled|out of memory|heap out of memory|exit code 137|MemoryError|Cannot allocate memory|\bKilled\b/i,
    title: 'The app ran out of memory', detail: 'The container was killed for exceeding its memory limit. Give it more RAM and redeploy.', fix: { type: 'increase_ram', label: 'Increase memory' } },
  { code: 'needs_database', re: /DATABASE_URL|DB_URL|POSTGRES_(?:URL|HOST|PASSWORD|USER)|P10(?:01|12)\b|Can'?t reach database server|ECONNREFUSED[^\n]*:5432|password authentication failed|MONGO(?:DB)?_URI|ECONNREFUSED[^\n]*:27017|ECONNREFUSED[^\n]*:3306|ER_ACCESS_DENIED|prisma[- ](?:db[- ]push|migrate)|database is uninitialized/i,
    title: 'The app needs a database', detail: 'It crashed while connecting to its database, and no database connection is configured. Add a database and set its connection string (e.g. DATABASE_URL) in Environment, then redeploy.', fix: { type: 'add_database', label: 'Add database / set DATABASE_URL' } },
  { code: 'needs_redis', re: /REDIS_URL|ECONNREFUSED[^\n]*:6379|redis[^\n]{0,40}(?:ECONNREFUSED|connection (?:refused|error))/i,
    title: 'The app needs Redis', detail: 'It could not reach a Redis server. Set REDIS_URL in Environment (or add a Redis service) and redeploy.', fix: { type: 'add_env', label: 'Set REDIS_URL' } },
  { code: 'missing_env', re: /(?:missing|required|must (?:be )?set|not set|undefined)[^\n]{0,70}(?:env(?:ironment)?|variable|secret|api[_ ]?key|token)|(?:env(?:ironment)? variable)[^\n]{0,50}(?:required|missing|not set|is not defined)|JWT_SECRET|NEXTAUTH_(?:SECRET|URL)|AUTH_SECRET|SECRET_KEY/i,
    title: 'A required environment variable is missing', detail: 'The app exited because a required setting was not provided. Check its documentation for required variables, add them in Environment, then redeploy.', fix: { type: 'add_env', label: 'Add environment variables' } },
  { code: 'port_in_use', re: /EADDRINUSE|address already in use/i,
    title: 'Port is already in use inside the app', detail: 'The app tried to bind a port another process in the same container already holds. Make sure it starts only one server.', fix: { type: 'check_start_command', label: 'Review start command' } },
  { code: 'missing_dependency', re: /Cannot find module|MODULE_NOT_FOUND|ModuleNotFoundError|No module named|cannot find package|ImportError/i,
    title: 'A dependency is missing', detail: 'The app could not load a module it needs. Make sure it is listed in package.json / requirements.txt and that the install step ran.', fix: { type: 'check_start_command', label: 'Check install/build commands' } },
  { code: 'bad_start_command', re: /missing script|npm ERR! (?:missing|code ENOENT)|command not found|No such file or directory[^\n]*(?:server|index|main|app|start)|can'?t open file/i,
    title: 'The start command failed', detail: 'The command that starts the app could not run (missing script or file). Set the correct start command in Build & run settings.', fix: { type: 'check_start_command', label: 'Set a start command' } },
  { code: 'permission_denied', re: /EACCES|permission denied/i,
    title: 'Permission denied inside the container', detail: 'The app tried to read or write somewhere it is not allowed (often a privileged port < 1024 or a read-only path).', fix: { type: 'check_start_command', label: 'Review port / file paths' } },
];

/** Port the app says it listens on, from its own logs. Returns { port, local } or null. */
function detectListening(logs) {
  const text = String(logs || '');
  if (!text) return null;
  const lines = text.split('\n').slice(-200);
  let found = null;
  const reUrl = /(?:https?:\/\/)?(0\.0\.0\.0|127\.0\.0\.1|localhost|\[::\]|\*):(\d{2,5})\b/i;
  const rePort = /\b(?:start(?:ing|ed)?(?: up)?|listen(?:ing|s)?|running|serv(?:ing|er)|ready|bound|available|up)\b[^\n]{0,80}?\bport\b[^\d\n]{0,6}(\d{2,5})\b|\bport\b\s*(?:is|=|:)?\s*(\d{2,5})\b[^\n]{0,40}(?:listening|started|running|ready)/i;
  const reColon = /(?:listening|listen(?:s|ing)? on|running (?:at|on)|started (?:at|on)|serving (?:at|on)|ready (?:at|on|on port))[^\n]{0,40}?:(\d{2,5})\b/i;
  for (const ln of lines) {
    let m;
    if ((m = reUrl.exec(ln)) && /listen|running|started|serving|ready|available|local/i.test(ln)) found = { port: +m[2], local: /127\.0\.0\.1|localhost/i.test(m[1]) };
    else if ((m = rePort.exec(ln))) found = { port: +(m[1] || m[2]), local: /127\.0\.0\.1|localhost/i.test(ln) };
    else if ((m = reColon.exec(ln))) found = { port: +m[1], local: /127\.0\.0\.1|localhost/i.test(ln) };
  }
  if (found && (found.port < 80 || found.port > 65535)) return null;
  return found;
}

function lastErrorLine(logs) {
  const lines = String(logs || '').split('\n').map(l => l.trim()).filter(Boolean);
  const hit = [...lines].reverse().find(l => /error|fail|fatal|exception|cannot|denied|refused/i.test(l));
  return (hit || lines[lines.length - 1] || '').slice(0, 300);
}

/**
 * Pure function: turn evidence into a diagnosis.
 * @param {{state:'running'|'crashed'|'unknown', logs:string, probe?:{status:number}, configuredPort?:number}} ev
 */
function diagnose(ev) {
  const logs = ev.logs || '';
  for (const sig of SIGNATURES) {
    if (sig.re.test(logs)) return { code: sig.code, title: sig.title, detail: sig.detail, fix: sig.fix, evidence: lastErrorLine(logs) };
  }
  const listen = detectListening(logs);
  if (ev.state === 'running') {
    if (listen && listen.port !== ev.configuredPort) {
      return { code: 'port_mismatch', title: `The app listens on port ${listen.port}, but we route to ${ev.configuredPort || 3000}`, detail: `Visitors get "Bad Gateway" because the proxy sends traffic to port ${ev.configuredPort || 3000} while your app is listening on ${listen.port}.`, fix: { type: 'set_port', port: listen.port, auto: true, label: `Use port ${listen.port}` }, evidence: lastErrorLine(logs) };
    }
    if (listen && listen.local) {
      return { code: 'bound_to_localhost', title: 'The app only listens on localhost', detail: 'It is bound to 127.0.0.1, which the proxy cannot reach. It must listen on 0.0.0.0.', fix: { type: 'set_host_env', auto: true, label: 'Bind to 0.0.0.0' }, evidence: lastErrorLine(logs) };
    }
    return { code: 'not_responding', title: 'The app is running but not answering', detail: `The proxy cannot get a response on port ${ev.configuredPort || 3000}. Check which port your app listens on and set it in Build & run settings, then redeploy.`, fix: { type: 'set_port', label: 'Set the correct port' }, evidence: lastErrorLine(logs) };
  }
  return { code: 'crashed', title: 'The app keeps crashing on startup', detail: 'The container starts and exits repeatedly. The last error from its logs is shown below.', fix: { type: 'view_logs', label: 'View logs' }, evidence: lastErrorLine(logs) };
}

function containerState(raw) {
  const s = String(raw || '').toLowerCase();
  if (s.startsWith('running')) return 'running';
  if (s.startsWith('restarting') || s.startsWith('exited') || s.startsWith('dead') || s.includes('crash')) return 'crashed';
  return 'unknown';
}

/**
 * Check one app and (maybe) auto-fix it. `app` must include coolify_url/coolify_token, domain,
 * coolify_app_uuid, port, health. Never throws. Returns { status, health } where status is one of
 * 'running' | 'unhealthy' | 'crashed' | 'building' (building = an auto-fix redeploy was started).
 */
async function checkApp(app, appRaw) {
  const node = { coolify_url: app.coolify_url, coolify_token: app.coolify_token };
  const prev = app.health && typeof app.health === 'object' ? app.health : {};
  const attempts = prev.autofix_attempts || {};
  const state = containerState(appRaw);
  const configuredPort = app.port || 3000;

  // Grace windows: (a) shortly after a deploy COMPLETES, (b) while a deployment is
  // STILL IN FLIGHT (queued/building — the container may not exist yet; diagnosing now
  // would mark a perfectly good first deploy 'crashed').
  try {
    const d = (await db.query(`SELECT status, completed_at, created_at FROM hosting_deployments WHERE app_id=$1 ORDER BY created_at DESC LIMIT 1`, [app.id])).rows[0];
    if (d && ['queued', 'building'].includes(d.status) && Date.now() - new Date(d.created_at).getTime() < 15 * 60 * 1000) {
      return { status: 'building', health: { ...prev, state: 'deploying', checked_at: new Date().toISOString() } };
    }
    if (d && d.status === 'success' && d.completed_at && Date.now() - new Date(d.completed_at).getTime() < GRACE_MS) return { status: 'running', health: { ...prev, state: 'starting', checked_at: new Date().toISOString() } };
  } catch { /* ignore */ }

  const now = new Date().toISOString();
  let p = { status: 0 };
  if (state === 'running' && app.domain) {
    p = await probe(app.domain);
    if (ALIVE(p.status)) return { status: 'running', health: { ok: true, http_status: p.status, latency_ms: p.ms, state: 'running', checked_at: now, autofix_attempts: attempts, last_autofix: prev.last_autofix || null } };
    // one quick retry to ride out a momentary blip
    await new Promise(r => setTimeout(r, 2500));
    p = await probe(app.domain);
    if (ALIVE(p.status)) return { status: 'running', health: { ok: true, http_status: p.status, latency_ms: p.ms, state: 'running', checked_at: now, autofix_attempts: attempts, last_autofix: prev.last_autofix || null } };
  }
  if (state === 'unknown') return { status: app.status, health: { ...prev, state: 'unknown', checked_at: now } };

  // Get the crash reason. A LIVE container's stdout is best, but a fully-crashed container returns
  // "Application is not running" with no logs — so fall back to the last deployment's build/run log
  // (Coolify keeps it after the container dies, and we persist it on hosting_deployments.logs).
  let logs = '';
  try { const l = await hosting.getLogs(node, app.coolify_app_uuid, 200); logs = String(l?.logs ?? l ?? ''); } catch { /* not running */ }
  if (!logs.trim() || /application is not running/i.test(logs)) {
    // (a) freshest: the Coolify deployment log for this app
    try {
      const cds = await hosting.listAppDeployments(node, app.coolify_app_uuid);
      const cd = Array.isArray(cds) ? cds[0] : null;
      if (cd && cd.logs) {
        const parsed = require('./hostingDeploymentReconciler').parseCoolifyLogs(cd.logs);
        const lines = [...parsed.visible, ...parsed.hidden].map(l => l.text);
        if (lines.length) logs = lines.join('\n');
      }
    } catch { /* ignore */ }
    // (b) stored on our deployment row
    if (!logs.trim()) {
      try { const r = await db.query(`SELECT logs FROM hosting_deployments WHERE app_id=$1 AND logs IS NOT NULL AND logs<>'' ORDER BY created_at DESC LIMIT 1`, [app.id]); if (r.rows[0]) logs = r.rows[0].logs; } catch { /* ignore */ }
    }
  }
  let dx = diagnose({ state, logs, probe: p, configuredPort });

  // The log names a variable the app did not get - but WE have it (app env / stored secrets): the platform failed to
  // deliver it (observed with Postiz: "Environment variable not found: DATABASE_URL" while DATABASE_URL was configured,
  // because the first container started before the env was set). Say that honestly and redeliver + redeploy once.
  const missing = [...new Set([...String(logs).matchAll(/(?:Environment variable not found|env(?:ironment)? variable[^\n]{0,20}(?:missing|not set|not found|required))[^A-Z_\n]{0,10}([A-Z][A-Z0-9_]{2,60})|([A-Z][A-Z0-9_]{2,60})\s+(?:is not set|is required|is missing|not defined)/g)].map((m) => m[1] || m[2]).filter(Boolean))];
  if (missing.length) {
    let configured = {};
    try { configured = typeof app.env_vars === 'string' ? JSON.parse(app.env_vars || '{}') : (app.env_vars || {}); } catch { configured = {}; }
    try { Object.assign(configured, await require('./secretsService').resolveEnvForApp(app.user_id, app.id)); } catch { /* store optional */ }
    const have = missing.filter((k) => configured[k] != null && configured[k] !== '' && configured[k] !== '(from secrets)');
    if (have.length) dx = { code: 'env_not_delivered', title: `The app did not receive ${have.join(', ')}`, detail: `${have.join(', ')} ${have.length === 1 ? 'is' : 'are'} configured, but the running container did not have ${have.length === 1 ? 'it' : 'them'}. Re-sending the environment and redeploying.`, fix: { type: 'redeliver_env', auto: true, label: 'Redeploy with environment' }, evidence: lastErrorLine(logs), env: configured };
    else dx = { ...dx, code: dx.code === 'needs_database' && missing.some((k) => /DATABASE|DB_|POSTGRES/.test(k)) ? 'needs_database' : 'missing_env', title: `Missing environment variable${missing.length > 1 ? 's' : ''}: ${missing.join(', ')}`,
      detail: `The app exited because ${missing.join(', ')} ${missing.length > 1 ? 'are' : 'is'} not set. Add ${missing.length > 1 ? 'them' : 'it'} in Environment (or attach a database), then redeploy.`, fix: { type: 'add_env', label: `Set ${missing[0]}` }, missing };
  }

  // ── automatic, safe fixes — at most once each per app ──────────────────────────────────
  let autofix = null;
  try {
    // Compose stacks: set_port / set_host_env autofixes write to /applications and would 404
    // on a service uuid — the port for compose apps lives in the fqdn suffix, not ports_exposes.
    if (app.build_pack === 'compose' && dx.fix?.auto && (dx.fix.type === 'set_port' || dx.fix.type === 'set_host_env')) {
      // skip; surface as a manual action only
    } else if (dx.fix?.auto && dx.fix.type === 'set_port' && dx.fix.port && !attempts.set_port) {
      await hosting.updateApp(node, app.coolify_app_uuid, { ports_exposes: String(dx.fix.port) });
      await db.query(`UPDATE hosting_apps SET port=$2 WHERE id=$1`, [app.id, dx.fix.port]);
      autofix = { type: 'set_port', from: configuredPort, to: dx.fix.port };
      attempts.set_port = 1;
    } else if (dx.fix?.auto && dx.fix.type === 'redeliver_env' && !attempts.redeliver_env) {
      if (app.build_pack === 'compose') { await hosting.setComposeEnvs(node, app.coolify_app_uuid, dx.env); }
      else await hosting.setEnvs(node, app.coolify_app_uuid, dx.env);
      autofix = { type: 'redeliver_env', keys: Object.keys(dx.env) };
      attempts.redeliver_env = 1;
      delete dx.env;                                   // never persist values into health JSON
    } else if (dx.fix?.auto && dx.fix.type === 'set_host_env' && !attempts.set_host_env) {
      if (app.build_pack === 'compose') { await hosting.setComposeEnvs(node, app.coolify_app_uuid, { HOST: '0.0.0.0', HOSTNAME: '0.0.0.0', BIND: '0.0.0.0' }); }
      else await hosting.setEnvs(node, app.coolify_app_uuid, { HOST: '0.0.0.0', HOSTNAME: '0.0.0.0', BIND: '0.0.0.0' });
      autofix = { type: 'set_host_env' };
      attempts.set_host_env = 1;
    } else if (dx.code === 'needs_database' && app.docker_image && app.build_pack !== 'compose' && !attempts.add_database) {
      // GENERAL auto-heal (no per-app list): the image crashed needing a DB. Replace the single
      // container with a compose stack (app + postgres on one internal network), set DATABASE_URL,
      // and let Docker run it. The old single-image uuid is gone, so we do NOT call deployApp here.
      const nodeRow = (await db.query(`SELECT coolify_url, coolify_token, coolify_project_uuid, coolify_env_uuid, coolify_server_uuid FROM hosting_nodes WHERE id=$1`, [app.node_id])).rows[0];
      if (nodeRow) {
        const up = await hosting.upgradeToCompose(nodeRow, app, {});
        await db.query(`UPDATE hosting_apps SET coolify_app_uuid=$2, build_pack='compose', env_vars=$3, status='building', last_error=NULL, last_deploy_at=NOW(), updated_at=NOW() WHERE id=$1`, [app.id, up.stack_uuid, JSON.stringify(up.env)]);
        await db.query(`UPDATE hosting_deployments SET status='cancelled', phase='Superseded', completed_at=NOW() WHERE app_id=$1 AND status IN ('queued','building')`, [app.id]).catch(() => {});
        await db.query(`INSERT INTO hosting_deployments (app_id, status, phase, trigger) VALUES ($1,'building','Initializing','autofix')`, [app.id]).catch(() => {});
        autofix = { type: 'add_database', stack_uuid: up.stack_uuid, env_keys: Object.keys(up.env) };
        attempts.add_database = 1;
        log.info('[health] auto-upgraded app to compose + postgres', { app: app.id, stack_uuid: up.stack_uuid });
        return { status: 'building', health: { ok: false, state: 'fixing', diagnosis: dx, last_autofix: { ...autofix, at: now, reason: dx.title }, autofix_attempts: attempts, checked_at: now } };
      }
    }
    if (autofix) {
      const dep = await hosting.deployApp(node, app.coolify_app_uuid);
      await db.query(`UPDATE hosting_deployments SET status='cancelled', phase='Superseded', completed_at=NOW() WHERE app_id=$1 AND status IN ('queued','building')`, [app.id]).catch(() => {});
      await db.query(`INSERT INTO hosting_deployments (app_id, status, phase, trigger, coolify_deployment_uuid) VALUES ($1,'building','Initializing','autofix',$2)`, [app.id, dep.deploymentUuid]).catch(() => {});
      log.info('[health] auto-fix applied', { app: app.id, autofix, diagnosis: dx.code });
      return { status: 'building', health: { ok: false, state: 'fixing', diagnosis: dx, last_autofix: { ...autofix, at: now, reason: dx.title }, autofix_attempts: attempts, checked_at: now } };
    }
  } catch (e) { log.warn('[health] auto-fix failed', { app: app.id, error: e.message }); }
  if (dx.env) delete dx.env;                         // decrypted values must never be stored in health JSON

  return {
    status: state === 'crashed' ? 'crashed' : 'unhealthy',
    health: { ok: false, http_status: p.status || null, state: state === 'crashed' ? 'crashed' : 'unreachable', diagnosis: dx, last_autofix: prev.last_autofix || null, autofix_attempts: attempts, checked_at: now },
  };
}

module.exports = { checkApp, diagnose, detectListening, containerState, probe, SIGNATURES };
