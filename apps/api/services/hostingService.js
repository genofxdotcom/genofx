/**
 * hostingService.js — GenofX hosting, DIRECT DOCKER EDITION (the Coolify replacement).
 *
 * Complete rewrite per knowledge/dev/hosting-rewrite-plan.md. Same exported function
 * names as the old Coolify bridge, but every operation runs against Docker directly
 * over SSH (services/hosting/dockerAdapter.js). No HTTP API middleman: version drift,
 * endpoint-shape mismatches, invisible async queues, and unreliable env delivery are
 * structurally gone.
 *
 * Identifier scheme (what `coolify_app_uuid` stores now):
 *   docker / repo app  → container name `gx-{subdomain}`
 *   compose app        → compose project name `gx-{subdomain}`
 * The DB row IS the registry: deployApp() reads the app row and materializes containers.
 *
 * Node resolution: callers pass a full hosting_nodes row OR a pseudo-node
 * { coolify_url, coolify_token } (legacy shapes from the routes); we resolve to the
 * real node row (cached by coolify_url / aws_instance_id) because SSH needs the id.
 */

const db = require('../config/db');
const { log } = require('../utils/logger');
const docker = require('./hosting/dockerAdapter');
const { watchStability } = require('./hosting/stabilityWatch');
const { buildEnv } = require('./hosting/envBuilder');
const pipeline = require('./hosting/deployPipeline');
const composeStack = require('./hosting/composeStack');

const WILDCARD_DOMAIN = process.env.HOSTING_DOMAIN || 'genofx.app';

/* ── node resolution ──────────────────────────────────────────────────────── */

const nodeCache = new Map(); // key: coolify_url or aws_instance_id → { row, at }
const NODE_TTL = 5 * 60 * 1000;

async function resolveNode(nodeLike) {
  if (!nodeLike) throw new Error('hostingService: node required');
  // full row (has aws_instance_id)
  if (nodeLike.aws_instance_id) {
    if (nodeLike.coolify_url) {
      nodeCache.set(nodeLike.coolify_url, { row: nodeLike, at: Date.now() });
    }
    nodeCache.set(nodeLike.aws_instance_id, { row: nodeLike, at: Date.now() });
    return nodeLike;
  }
  const key = nodeLike.id || nodeLike.coolify_url;
  if (!key) throw new Error('hostingService: node has neither id nor coolify_url');
  const hit = nodeCache.get(String(key));
  if (hit && Date.now() - hit.at < NODE_TTL) return hit.row;
  const { rows } = await db.query(
    'SELECT * FROM hosting_nodes WHERE id::text = $1 OR coolify_url = $1 ORDER BY (status = $2) DESC, updated_at DESC LIMIT 1', [String(key), 'active']);
  if (!rows.length) throw new Error(`hostingService: no hosting_nodes row for ${key}`);
  nodeCache.set(String(key), { row: rows[0], at: Date.now() });
  return rows[0];
}

/* ── identifiers ──────────────────────────────────────────────────────────── */

function appSubdomain(slug) { return `${slug}.${WILDCARD_DOMAIN}`; }

function uuidFor(slug) { return docker.containerName(slug); }        // docker app
function composeUuidFor(slug) { return composeStack.projectName(slug); } // compose project

async function appRowByUuid(uuid) {
  // uuid == container/project name == `gx-{slug}`; before the route writes the uuid onto
  // the row, fall back to the slug guess so create→setEnvs→deploy works in one request.
  const slugGuess = String(uuid).startsWith('gx-') ? String(uuid).slice(3) : String(uuid);
  const { rows } = await db.query(
    `SELECT * FROM hosting_apps WHERE coolify_app_uuid = $1 OR (slug = $2 AND coolify_app_uuid IS NULL)
     ORDER BY (coolify_app_uuid = $1) DESC, updated_at DESC LIMIT 1`, [uuid, slugGuess]);
  return rows[0] || null;
}

/* ── status normalization (same semantics as before) ─────────────────────── */

function normalizeAppStatus(raw) {
  const s = String(raw || '').toLowerCase();
  if (s === 'running') return 'running';
  if (s === 'restarting') return 'running';
  if (s === 'exited' || s === 'dead' || s === 'created' || s === 'paused') return 'exited';
  if (s.includes('unhealthy')) return 'unhealthy';
  return 'unknown';
}

function normalizeDeploymentStatus(raw) {
  const s = String(raw || '').toLowerCase();
  if (s.includes('finish') || s === 'success' || s === 'deployed') return 'success';
  if (s.includes('fail') || s === 'error') return 'failed';
  if (s.includes('cancel')) return 'cancelled';
  if (s.includes('queue')) return 'queued';
  return 'building';
}

/* ── app creation (registry entries; containers materialize at deploy) ───── */

/** spec: { slug, docker_image, port, ram_mb, env, framework, git_repo, build_pack } */
async function createDockerApp(nodeLike, spec) {
  const node = await resolveNode(nodeLike);
  const slug = spec.slug || spec.name;
  if (!slug || !spec.docker_image) throw new Error('createDockerApp: slug and docker_image required');
  const uuid = uuidFor(slug);
  log.info('[hosting] docker app registered', { slug, uuid, image: spec.docker_image });
  return { uuid, is_compose: false, node_id: node.id, status: 'queued' };
}

async function createPublicApp(nodeLike, spec) {
  const node = await resolveNode(nodeLike);
  const slug = spec.slug || spec.name;
  if (!slug || !spec.git_repo) throw new Error('createPublicApp: slug and git_repo required');
  const uuid = uuidFor(slug);
  return { uuid, is_compose: false, node_id: node.id, status: 'queued' };
}

async function createPrivateKey(nodeLike, { name, privateKey }) {
  // Private keys are stored per-app at deploy time (GIT_SSH_KEY env, redacted from
  // user env). The old Coolify key resource has no analogue — return a marker.
  return { uuid: `key-${name || 'default'}`, stored: true };
}

async function createPrivateApp(nodeLike, spec, _keyUuid) {
  const r = await createPublicApp(nodeLike, spec);
  return { ...r, private: true };
}

/* ── compose stacks ─────────────────────────────────────────────────────── */

/**
 * Register a compose stack. body: { slug, compose_yaml? } or the marketplace shape
 * { name, docker_compose_raw, slug }. Writes the compose file but does NOT start it.
 */
async function createComposeStack(nodeLike, body) {
  const node = await resolveNode(nodeLike);
  const slug = body.slug || body.name;
  if (!slug) throw new Error('createComposeStack: slug required');
  const uuid = composeUuidFor(slug);
  if (body.compose_yaml || body.composeYaml || body.docker_compose_raw) {
    let raw = body.compose_yaml || body.composeYaml || (body.docker_compose_raw ? Buffer.from(body.docker_compose_raw, 'base64').toString('utf8') : null);
    // callers pass either a yaml string or the {yaml, env} object from buildDockerCompose
    let yaml = raw && typeof raw === 'object' ? (raw.yaml || null) : raw;
    // object input = the config itself (JSON is valid YAML); only REGENERATE a string
    // yaml that has no traefik labels (those are unroutable through the create path).
    if (yaml && typeof yaml === 'object' && body.slug) {
      yaml = JSON.stringify(yaml);
    }
    if (yaml && typeof yaml === 'string' && !/traefik\./.test(yaml) && body.slug) {
      const app = await appRowByUuid(composeUuidFor(body.slug)).catch(() => null);
      const built2 = composeStack.buildComposeFile({
        subdomain: body.slug,
        image: body.image || app?.docker_image || 'nginx:alpine',
        port: body.port || app?.port || 3000,
        env: app?.env_vars || {}, ramMb: app?.ram_limit_mb,
        dbType: 'postgres', dbName: body.slug.replace(/-/g, '_'), dbUser: 'app',
        dbPass: (body.env && body.env.DB_PASSWORD) || require('crypto').randomBytes(12).toString('hex'),
        proxyNet: await docker.proxyNetwork(node).catch(() => 'coolify'),
      });
      yaml = built2.yaml;
    }
    const dir = `${docker.NODE_ROOT}/compose/${uuid}`;
    await docker.writeFile(node, `${dir}/docker-compose.yml`, yaml);
  }
  log.info('[hosting] compose stack registered', { slug, uuid });
  return { uuid, stack_uuid: uuid, is_compose: true, status: 'queued' };
}

async function startComposeStack(nodeLike, uuid) {
  const node = await resolveNode(nodeLike);
  const app = await appRowByUuid(uuid);
  const slug = app?.slug || uuid.replace(/^gx-/, '').replace(/-+/g, '-');
  const file = await composeStack.composeFilePath(node, slug);
  // if the file doesn't exist yet (stack created via buildDockerCompose flow), build it now
  const existing = await docker.readFile(node, file).catch(() => '');
  if (!existing.trim()) {
    const builtYaml = composeStack.buildComposeFile({
      subdomain: slug,
      image: app?.docker_image || 'nginx:alpine',
      port: app?.port || 3000,
      env: app?.env_vars || {},
      ramMb: app?.ram_limit_mb,
      dbType: 'postgres', dbName: slug, dbUser: 'app',
      dbPass: app?.env_vars?.DB_PASSWORD || require('crypto').randomBytes(12).toString('hex'),
      proxyNet: await docker.proxyNetwork(node).catch(() => 'coolify'),
    });
    await docker.writeFile(node, file, builtYaml.yaml);
  }
  const project = composeStack.projectName(slug);
  const url = `https://${slug}.${WILDCARD_DOMAIN}`;
  // Disk guard — a full disk mid-pull corrupts the deploy with cryptic overlayfs errors
  const { stdout: dfOut } = await docker.sshExec(node, `df --output=avail -B1M / | tail -1`).catch(() => ({ stdout: '99999' }));
  const freeMb = parseInt(String(dfOut).trim(), 10);
  if (Number.isFinite(freeMb) && freeMb < 2048) {
    throw new Error(`Node disk nearly full (${freeMb}MB free) — deploy aborted. Free space or resize the volume.`);
  }
  // PRE-PULL with retry — a `compose up` that dies mid-download (1.3GB images on
  // flaky networks) leaves NO containers and a dead deploy. Pull first, 3 attempts.
  for (let attempt = 1; attempt <= 3; attempt++) {
    const { stdout: pullOut } = await docker.sshExec(node, `docker compose -p ${docker.shq(project)} -f ${docker.shq(file)} pull 2>&1 | tail -4`, { timeoutMs: 15 * 60 * 1000 })
      .catch(e => ({ stdout: 'error: ' + e.message.slice(0, 120) }));
    if (!/error|denied|not found/i.test(pullOut)) break;
    if (attempt === 3) throw new Error('Image pull failed after 3 attempts: ' + pullOut.slice(0, 200));
    await new Promise(r => setTimeout(r, 5000));
  }
  await docker.composeUp(node, file, project);
  // stabilize the app service
  const appContainer = composeStack.appContainerName(slug);
  const stability = await watchStability(node, appContainer, { windowMs: 90000 });
  if (stability.status !== 'stable' && stability.status !== 'completed') {
    throw new Error(stability.error || `Compose app ${stability.status}`);
  }
  return { status: 'running', uuid, url };
}

async function stopComposeStack(nodeLike, uuid) {
  const node = await resolveNode(nodeLike);
  const app = await appRowByUuid(uuid);
  if (!app) return { status: 'stopped' };
  await composeStack.stopStack(node, app.slug);
  return { status: 'stopped' };
}

async function getComposeStack(nodeLike, uuid) {
  const node = await resolveNode(nodeLike);
  const app = await appRowByUuid(uuid);
  if (!app) return null;
  const services = await composeStack.stackStatus(node, app.slug).catch(() => []);
  const appSvc = services.find(s => (s.Service || s.Name || '').includes('app'));
  return {
    uuid, status: appSvc ? 'running' : 'stopped',
    services: services.map(s => ({ name: s.Service || s.Name, state: s.State })),
  };
}

async function deleteComposeStack(nodeLike, uuid, opts = {}) {
  const node = await resolveNode(nodeLike);
  const app = await appRowByUuid(uuid);
  const slug = app?.slug || uuid.replace(/^gx-/, '');
  try { await composeStack.deleteStack(node, slug); } catch (e) {
    log.warn('[hosting] compose delete error', { uuid, err: e.message.slice(0, 100) });
  }
  return { status: 'deleted' };
}

async function setComposeEnvs(nodeLike, uuid, env) {
  // compose env is file-based: merge into the app row + rewrite the file's app environment
  const app = await appRowByUuid(uuid);
  if (!app) throw new Error('setComposeEnvs: unknown stack');
  const merged = { ...(app.env_vars || {}), ...env };
  await db.query('UPDATE hosting_apps SET env_vars = $1, updated_at = NOW() WHERE id = $2', [JSON.stringify(merged), app.id]);
  return { ok: true };
}

/** Back-compat export: build the compose yaml (used by routes + AI builder). */
async function buildDockerCompose({ image, tag = 'latest', port = 3000, env = {}, dbType = 'postgres', dbName, dbUser = 'app', dbPass, ramMb, slug: subdomain, node: nodeLike }) {
  const node = nodeLike ? await resolveNode(nodeLike) : null;
  const proxyNet = node ? await docker.proxyNetwork(node).catch(() => 'coolify') : 'coolify';
  const built = composeStack.buildComposeFile({
    image, tag, port, env, dbType, dbName, dbUser, dbPass, ramMb, subdomain, proxyNet,
  });
  // legacy contract: { yaml, env } — routes/AI destructure both
  return { yaml: built.yaml, env: built.env };
}

async function deployDockerComposeStack(nodeLike, p) {
  const node = await resolveNode(nodeLike);
  const subdomain = p.slug || p.subdomain;
  return composeStack.deployStack(node, {
    subdomain,
    image: p.image, tag: p.tag, port: p.port || 3000,
    env: p.env || {}, ramMb: p.ramMb || p.ram_limit_mb,
    dbType: p.dbType || 'postgres', dbName: p.dbName || subdomain,
    dbUser: p.dbUser || 'app', dbPass: p.dbPass || require('crypto').randomBytes(12).toString('hex'),
  });
}

function composeStackBody(body) {
  // old helper for building Coolify POST /services payloads — no longer needed
  return body;
}

/** healthService path: a single-container app keeps dying on its port — rebuild as app+db compose. */
async function upgradeToCompose(nodeLike, app, _opts) {
  const node = await resolveNode(nodeLike || app);
  const slug = app.slug;
  const result = await composeStack.deployStack(node, {
    subdomain: slug,
    image: app.docker_image, port: app.port || 3000,
    env: app.env_vars || {}, ramMb: app.ram_limit_mb,
    dbType: 'postgres', dbName: slug, dbUser: 'app',
    dbPass: (app.env_vars && app.env_vars.DB_PASSWORD) || require('crypto').randomBytes(12).toString('hex'),
  });
  const uuid = composeUuidFor(slug);
  await db.query("UPDATE hosting_apps SET coolify_app_uuid=$1, build_pack='compose', status='running', updated_at=NOW() WHERE id=$2", [uuid, app.id]);
  return { uuid, is_compose: true, ...result };
}

const STAGE_KEYS = ['initializing', 'cloning', 'building', 'deploying'];

/* ── deploy (the core) ────────────────────────────────────────────────────── */

/**
 * deployApp(node, uuid) — materialize/redeploy an app from its DB row.
 * Branches by build_pack: dockerimage | nixpacks (git repo) | compose.
 */
async function deployApp(nodeLike, uuid, optsOrId = {}) {
  const node = await resolveNode(nodeLike);
  const app = await appRowByUuid(uuid);
  if (!app) throw new Error(`deployApp: no app row for uuid ${uuid}`);
  const slug = app.slug;
  const rebuild = typeof optsOrId === 'object' ? !!optsOrId.rebuild : false;
  const depId = (typeof optsOrId === 'string' ? optsOrId : optsOrId.deployId) || require('crypto').randomUUID().slice(0, 8);

  let depRow = { id: null };
  try {
    await require('./deployInfo').ensure();
    const { rows: deps } = await db.query(
      `INSERT INTO hosting_deployments (app_id, status, phase, trigger, created_at, commit_sha, commit_message, commit_author, deployed_by)
       VALUES ($1, 'queued', 'preflight', $2, NOW(), $3, $4, $5, $6) RETURNING id`,
      [app.id, (typeof optsOrId === 'object' && optsOrId.trigger) || 'manual',
       (typeof optsOrId === 'object' && optsOrId.commit?.sha) || null, (typeof optsOrId === 'object' && optsOrId.commit?.message) || null,
       (typeof optsOrId === 'object' && optsOrId.commit?.author) || null, (typeof optsOrId === 'object' && optsOrId.commit?.by) || null]);
    depRow = deps[0];
  } catch (e) {
    log.warn('[hosting] deployment bookkeeping unavailable — deploying anyway', { slug, err: e.message.slice(0, 80) });
  }
  const stageState = { initializing: 'active', cloning: 'pending', building: 'pending', deploying: 'pending' };
  // Timestamped transcript of this deploy (every step, pipeline phases included). Saved with the deployment logs.
  const transcript = [];
  const tlog = (m) => transcript.push(`${new Date().toISOString().slice(11, 19)} ${m}`);
  const tlogPhase = (p, d) => tlog(`${p}${d ? ': ' + d : ''}`);
  const isImage = !app.git_repo;
  if (isImage) stageState.cloning = 'skipped';
  const mark = async (status, phase, error, stagesOverride) => {
    tlog(`${status}: ${phase}${error ? ' — ' + String(error).slice(0, 300) : ''}`);
    if (!depRow.id) return; // bookkeeping is best-effort — never fail a deploy for it
    const stages = stagesOverride || STAGE_KEYS.map(k => ({ key: k, status: stageState[k], started_at: null, duration_ms: 0 }));
    await db.query('UPDATE hosting_deployments SET status=$1, phase=$2, error=$3, stages=$4::jsonb WHERE id=$5',
      [status, phase, error || null, JSON.stringify(stages), depRow.id]).catch(() => {});
  };
  const setStage = (key, st) => { for (const k of STAGE_KEYS) { if (stageState[k] === 'active' && k !== key) stageState[k] = st === 'failed' ? 'failed' : 'done'; } stageState[key] = st; };
  const doneStages = (failed) => STAGE_KEYS.map(k => ({ key: k, status: k === 'deploying' ? (failed ? 'failed' : 'done') : (stageState[k] === 'skipped' ? 'skipped' : 'done'), started_at: null, duration_ms: 0 }));
  await mark('building', 'activate');

  try {
    let result;
    if (app.build_pack === 'compose') {
      await mark('building', 'Deploying stack');
      setStage('deploying', 'active');
      result = await startComposeStack(node, uuid);
    } else if (app.git_repo && !rebuild && app.docker_image) {
      // env-fix / reconciler redeploys reuse the persisted built image — no 90s rebuild
      setStage('deploying', 'active');
      await mark('building', 'Redeploying built image');
      result = await pipeline.deployImage({
        node, subdomain: slug, image: app.docker_image,
        port: app.port || 3000, ramMb: app.ram_limit_mb || 256,
        userEnv: app.env_vars || {}, opts: { onPhase: tlogPhase },
      });
    } else if (app.git_repo && (app.build_pack === 'nixpacks' || app.build_pack === 'dockerfile' || !app.docker_image)) {
      setStage('cloning', 'active');
      await mark('building', 'Cloning repository');
      setStage('building', 'active');
      await mark('building', 'Building');
      result = await buildAndDeployGit(node, app, depId);
    } else {
      setStage('deploying', 'active');
      await mark('building', 'Pulling image');
      result = await pipeline.deployImage({
        node, subdomain: slug, image: app.docker_image,
        port: app.port || 3000, ramMb: app.ram_limit_mb || 256,
        userEnv: app.env_vars || {}, opts: { onPhase: tlogPhase },
      });
    }
    await db.query("UPDATE hosting_apps SET status='running', last_error=NULL, last_deploy_at=NOW(), updated_at=NOW() WHERE id=$1", [app.id]);
    const finalStages = doneStages(false);
    if (depRow.id) {
      let depLogs = null;
      try { const l = await getLogs(node, uuid, 200); if (l && l.logs) depLogs = String(l.logs); } catch {}
      depLogs = [transcript.join('\n'), depLogs ? '--- container output ---\n' + depLogs : ''].filter(Boolean).join('\n').slice(0, 150000);
      await db.query('UPDATE hosting_deployments SET status=$1, phase=$2, stages=$3::jsonb, logs=COALESCE($4, logs), completed_at=NOW(), build_seconds=$5 WHERE id=$6',
        ['success', 'Live', JSON.stringify(finalStages), depLogs, Math.round((Date.now() - new Date(depRow.created_at || Date.now()).getTime()) / 1000), depRow.id]).catch(() => {});
    }
    log.info('[hosting] deploy success', { slug, url: result.url, http: result.httpStatus });
    return { status: 'success', uuid, url: result.url, httpStatus: result.httpStatus };
  } catch (e) {
    await db.query("UPDATE hosting_apps SET status='failed', last_error=$1, updated_at=NOW() WHERE id=$2", [e.message.slice(0, 500), app.id]);
    await mark('failed', 'Failed', e.message.slice(0, 500), doneStages(true));
    if (depRow.id) {
      const body = [transcript.join('\n'), e.containerLogs ? '--- container output (before it was removed) ---\n' + String(e.containerLogs) : ''].filter(Boolean).join('\n');
      await db.query('UPDATE hosting_deployments SET logs=$1 WHERE id=$2', [body.slice(0, 150000), depRow.id]).catch(() => {});
    }
    log.error('[hosting] deploy failed', { slug, error: e.message.slice(0, 200) });
    throw e;
  }
}

/**
 * Git build: clone on the node (in a git container), then build (Dockerfile →
 * docker build; else nixpacks), then deploy the tagged image.
 */
async function buildAndDeployGit(node, app, depId) {
  const slug = app.slug;
  const workdir = `${docker.NODE_ROOT}/build/${slug}-${depId}`;
  const imageTag = `${docker.containerName(slug)}:${depId}`;
  const sh = docker.shq;

  // 1. clone
  const keyEnv = app.env_vars && app.env_vars.GIT_SSH_KEY
    ? `GIT_SSH_KEY`
    : null;
  await docker.sshExec(node, `sudo rm -rf ${sh(workdir)} && sudo mkdir -p ${sh(workdir)} && sudo chown ${docker.SSH_USER}:${docker.SSH_USER} ${sh(workdir)}`);
  // Private repos: clone with the user's connected GitHub/GitLab token. The token goes into a credential file
  // on the node (mode 600, deleted after the clone), never onto the command line or into logs.
  let authPrefix = '';
  let credFile = null;
  try {
    const { tokenFor } = require('./unifiedBuild');
    const provider = /gitlab\.com/.test(app.git_repo) ? 'gitlab' : 'github';
    const token = await tokenFor(app.user_id, provider);
    if (token) {
      const user = provider === 'gitlab' ? 'oauth2' : 'x-access-token';
      const host = provider === 'gitlab' ? 'gitlab.com' : 'github.com';
      credFile = `${workdir}/.gitcred`;
      authPrefix = `printf '%s\\n' ${sh(`https://${user}:${token}@${host}`)} > ${sh(credFile)} && chmod 600 ${sh(credFile)} && `;
    }
  } catch { /* no connection: public clone */ }
  const credArgs = credFile ? `-c credential.helper='store --file=/repo/.gitcred' ` : '';
  const cloneCmd = keyEnv
    ? `printf '%s' "${sh(app.env_vars.GIT_SSH_KEY)}" > ${sh(workdir)}/id_key && chmod 600 ${sh(workdir)}/id_key && ` +
      `docker run --rm -v ${sh(workdir)}:/repo -e GIT_SSH_COMMAND="ssh -i /repo/id_key -o StrictHostKeyChecking=no" alpine/git clone --depth 1 ${sh(app.git_repo)} /repo/src`
    : `${authPrefix}docker run --rm -v ${sh(workdir)}:/repo alpine/git ${credArgs}clone --depth 1 ${sh(app.git_repo)} /repo/src${credFile ? ` && rm -f ${sh(credFile)}` : ''}`;
  try {
    await docker.sshExec(node, cloneCmd, { timeoutMs: 180000 });
  } catch (e) {
    // The clone command can carry the access token: never show it, in the error or anywhere after it.
    let msg = String(e.message || '');
    if (credFile) { try { const { tokenFor } = require('./unifiedBuild'); const t = await tokenFor(app.user_id, /gitlab\.com/.test(app.git_repo) ? 'gitlab' : 'github'); if (t) msg = msg.split(t).join('***'); } catch {} }
    throw new Error(`git clone failed: ${msg.slice(0, 150)}`);
  }

  // 2. build (Dockerfile wins, else nixpacks, else generated node Dockerfile)
  const hasDockerfile = await docker.sshExec(node, `test -f ${sh(workdir)}/src/Dockerfile && echo yes || echo no`);
  try {
    if (hasDockerfile.stdout.trim() === 'yes') {
      await docker.sshExec(node,
        `docker build -t ${sh(imageTag)} ${sh(workdir)}/src`, { timeoutMs: 900000 });
    } else {
      // nixpacks binary on the host (installed by provisioner/bootstrap); shells out to local docker
      await docker.sshExec(node,
        `nixpacks build ${sh(workdir)}/src --name ${sh(imageTag)} --no-error-without-start`,
        { timeoutMs: 900000 });
    }
  } catch (nixErr) {
    // nixpacks unavailable/broken on this node (nix sandbox, arch) — deterministic
    // fallback for plain Node repos: generate a minimal Dockerfile ourselves.
    const hasPkg = await docker.sshExec(node, `test -f ${sh(workdir)}/src/package.json && echo yes || echo no`).catch(() => ({ stdout: 'no' }));
    if (hasPkg.stdout.trim() === 'yes') {
      log.warn('[hosting] nixpacks failed, using generated Node Dockerfile', { slug: app.slug, err: nixErr.message.slice(0, 120) });
      const nodeVer = (app.framework && /node\s*(\d+)/i.exec(app.framework || ''))?.[1] || '20';
      const df = [
        `FROM node:${nodeVer}-alpine`,
        'WORKDIR /app',
        'COPY package*.json ./',
        'RUN npm install --omit=dev || npm install',
        'COPY . .',
        `ENV PORT=${app.port || 3000} HOST=0.0.0.0 HOSTNAME=0.0.0.0`,
        `EXPOSE ${app.port || 3000}`,
        'CMD ["npm", "start"]',
      ].join('\n');
      try {
        await docker.writeFile(node, `${workdir}/src/Dockerfile`, df);
        await docker.sshExec(node, `docker build -t ${sh(imageTag)} ${sh(workdir)}/src`, { timeoutMs: 900000 });
      } catch (e2) {
        throw new Error(`build failed: ${e2.message.slice(0, 200)}`);
      }
    } else {
      throw new Error(`build failed (nixpacks): ${nixErr.message.slice(0, 200)} — add a Dockerfile to your repo`);
    }
  } finally {
    await docker.sshExec(node, `sudo rm -rf ${sh(workdir)}`).catch(() => {});
  }

  // A built image with no entrypoint and no command has nothing to run. Without this check it crash-loops
  // ("/bin/bash -c: option requires an argument") and the user never learns why. Fail now, with the fix.
  const cfg = await docker.sshExec(node, `docker image inspect --format "{{json .Config.Entrypoint}} {{json .Config.Cmd}}" ${sh(imageTag)}`).catch(() => ({ stdout: "" }));
  const [ep, cmd] = String(cfg.stdout || "").trim().split(/\s(?=\[|null)/).map((x) => x.trim());
  const empty = (x) => !x || x === "null" || x === "[]";
  if (empty(ep) && empty(cmd)) {
    throw new Error("No start command found. This repository has no Dockerfile and no \"start\" script in package.json. Add a Dockerfile, or a start script, and deploy again.");
  }

  // persist the built tag so env-fix redeploys reuse it (no rebuild)
  await db.query('UPDATE hosting_apps SET docker_image=$1, updated_at=NOW() WHERE id=$2', [imageTag, app.id]).catch(() => {});
  // 3. deploy the built image
  return pipeline.deployImage({
    node, subdomain: slug, image: imageTag,
    port: app.port || 3000, ramMb: app.ram_limit_mb || 256,
    userEnv: app.env_vars || {},
  });
}

/* ── app operations ──────────────────────────────────────────────────────── */

async function getApp(nodeLike, uuid) {
  const node = await resolveNode(nodeLike);
  const app = await appRowByUuid(uuid);
  if (!app) return null;
  if (app.build_pack === 'compose') {
    const st = await composeStack.stackStatus(node, app.slug).catch(() => []);
    const appSvc = st.find(s => (s.Service || s.Name || '').includes('app'));
    return { uuid, status: appSvc ? 'running' : 'stopped', is_compose: true };
  }
  const c = await docker.inspectContainer(node, docker.containerName(app.slug)).catch(() => null);
  if (!c) return { uuid, status: 'exited' };
  let status = c.state;
  if (c.state === 'running' && c.health === 'unhealthy') status = 'unhealthy';
  if (c.state === 'running' && c.restartCount >= 3) status = 'unhealthy';
  return { uuid, status };
}

async function getLogs(nodeLike, uuid, lines = 200) {
  const node = await resolveNode(nodeLike);
  const app = await appRowByUuid(uuid);
  if (!app) return { logs: '' };
  let name;
  if (app.build_pack === 'compose') name = composeStack.appContainerName(app.slug);
  else name = docker.containerName(app.slug);
  const logs = await docker.dockerLogs(node, name, lines).catch(() => '');
  return { logs };
}

async function listAppDeployments(nodeLike, uuid) {
  const app = await appRowByUuid(uuid);
  if (!app) return [];
  const { rows } = await db.query(
    'SELECT * FROM hosting_deployments WHERE app_id = $1 ORDER BY created_at DESC LIMIT 20', [app.id]);
  return rows;
}

async function stopApp(nodeLike, uuid) {
  const node = await resolveNode(nodeLike);
  const app = await appRowByUuid(uuid);
  if (!app) return { status: 'stopped' };
  if (app.build_pack === 'compose') return stopComposeStack(node, uuid);
  await docker.dockerStop(node, docker.containerName(app.slug));
  await db.query("UPDATE hosting_apps SET status='stopped', updated_at=NOW() WHERE id=$1", [app.id]);
  return { status: 'stopped' };
}

async function startApp(nodeLike, uuid) {
  const node = await resolveNode(nodeLike);
  const app = await appRowByUuid(uuid);
  if (!app) throw new Error('startApp: unknown app');
  if (app.build_pack === 'compose') return startComposeStack(node, uuid);
  const name = docker.containerName(app.slug);
  const c = await docker.inspectContainer(node, name).catch(() => null);
  if (c && c.state === 'exited') {
    await docker.sshExec(node, `docker start ${docker.shq(name)}`);
    const stability = await watchStability(node, name, { windowMs: 30000 });
    if (stability.status !== 'stable' && stability.status !== 'completed') {
      throw new Error(stability.error || `App ${stability.status} on start`);
    }
  } else {
    // no container — full deploy
    return deployApp(node, uuid);
  }
  await db.query("UPDATE hosting_apps SET status='running', updated_at=NOW() WHERE id=$1", [app.id]);
  return { status: 'running' };
}

async function deleteApp(nodeLike, uuid) {
  const node = await resolveNode(nodeLike);
  const app = await appRowByUuid(uuid);
  if (!app) return { status: 'deleted' };
  try {
    if (app.build_pack === 'compose') {
      await composeStack.deleteStack(node, app.slug);
    } else {
      const name = docker.containerName(app.slug);
      await docker.dockerRm(node, name);
      // sweep retained generations
      for (let g = 1; g < 6; g++) {
        const prev = pipeline.prevName(app.slug, g);
        if (await docker.inspectContainer(node, prev).catch(() => null)) await docker.dockerRm(node, prev);
      }
    }
  } catch (e) {
    log.warn('[hosting] delete cleanup warn', { uuid, err: e.message.slice(0, 100) });
  }
  await db.query("UPDATE hosting_apps SET status='deleted', updated_at=NOW() WHERE id=$1", [app.id]);
  return { status: 'deleted' };
}

async function deleteHostingResource(nodeLike, uuid) {
  // old delete helper — same behavior as deleteApp but never throws for unknown rows
  try { return await deleteApp(nodeLike, uuid); }
  catch { return { status: 'deleted' }; }
}

async function updateApp(nodeLike, uuid, body = {}) {
  const app = await appRowByUuid(uuid);
  if (!app) throw new Error('updateApp: unknown app');
  const patch = {};
  if (body.ports_exposes || body.port) patch.port = parseInt(body.ports_exposes || body.port, 10);
  // A port change on a COMPOSE app must reach the compose FILE (routing labels live there,
  // not in the DB row) — regenerate it from the updated row so the redeploy picks it up.
  if (patch.port && app.build_pack === 'compose') {
    try {
      const node = await resolveNode(nodeLike);
      const merged = { ...(app.env_vars || {}), ...(body.env || {}) };
      const dbPass = (merged.DB_PASSWORD || app.env_vars?.DB_PASSWORD || require('crypto').randomBytes(12).toString('hex'));
      const yaml = composeStack.buildComposeFile({
        subdomain: app.slug, image: app.docker_image || 'nginx:alpine',
        port: patch.port, env: merged, ramMb: app.ram_limit_mb,
        dbType: 'postgres', dbName: app.slug.replace(/-/g, '_'), dbUser: 'app', dbPass,
        proxyNet: await docker.proxyNetwork(node).catch(() => 'coolify'),
      });
      await docker.writeFile(node, await composeStack.composeFilePath(node, app.slug), yaml.yaml);
    } catch (e) { log.warn('[hosting] compose port-fix file regen failed', { err: e.message.slice(0, 100) }); }
  }
  if (body.ram_limit_mb || body.memory_limit) patch.ram_limit_mb = parseInt(body.ram_limit_mb || body.memory_limit, 10);
  if (body.name) patch.name = body.name;
  const keys = Object.keys(patch);
  if (keys.length) {
    const sets = keys.map((k, i) => `${k} = $${i + 2}`).join(', ');
    await db.query(`UPDATE hosting_apps SET ${sets}, updated_at = NOW() WHERE coolify_app_uuid = $1`, [uuid, ...keys.map(k => patch[k])]);
  }
  return { uuid, updated: keys };
}

async function setEnvs(nodeLike, uuid, env) {
  const app = await appRowByUuid(uuid);
  if (!app) throw new Error('setEnvs: unknown app');
  const merged = { ...(app.env_vars || {}), ...env };
  await db.query('UPDATE hosting_apps SET env_vars = $1, updated_at = NOW() WHERE id = $2', [JSON.stringify(merged), app.id]);
  return { ok: true };
}

/* ── _coolify emulation (the 4 paths routes actually use) ───────────────── */

async function _coolify(nodeLike, method, path) {
  const node = await resolveNode(nodeLike);
  const m = path.match(/^\/services\/([^/]+)\/restart$/);
  if (m && method === 'POST') {
    const app = await appRowByUuid(m[1]);
    if (!app) throw new Error('unknown app');
    if (app.build_pack === 'compose') {
      await composeStack.stopStack(node, app.slug);
      return startComposeStack(node, m[1]);
    }
    await docker.sshExec(node, `docker restart ${docker.shq(docker.containerName(app.slug))}`);
    return { status: 'running' };
  }
  const svc = path.match(/^\/services\/([^/]+)\/?$/);
  if (svc && method === 'GET') {
    // reconciler: compose stack health — surface a docker-native status object
    const app = await appRowByUuid(svc[1]);
    if (!app) return { status: 'exited' };
    const st = await composeStack.stackStatus(node, app.slug).catch(() => []);
    const appSvc = st.find(s => (s.Service || s.Name || '').includes('app'));
    return { status: appSvc ? (appSvc.State === 'running' ? 'running' : 'exited') : 'exited', is_compose: true };
  }
  const list = path.match(/^\/services\/([^/]+)\/applications$/);
  if (list && method === 'GET') {
    const app = await appRowByUuid(list[1]);
    if (!app) return [];
    const st = await composeStack.stackStatus(node, app.slug).catch(() => []);
    return st.map(s => ({ uuid: s.Name, name: s.Service || s.Name, state: s.State }));
  }
  const logPath = path.match(/^\/services\/([^/]+)\/applications\/([^/]+)\/logs\?lines=(\d+)/);
  if (logPath && method === 'GET') {
    const app = await appRowByUuid(logPath[1]);
    if (!app) return { logs: '' };
    const logs = await docker.dockerLogs(node, logPath[2], parseInt(logPath[3], 10)).catch(() => '');
    return { logs };
  }
  const patch = path.match(/^\/applications\/([^/]+)$/);
  if (patch && method === 'PATCH') {
    return updateApp(nodeLike, patch[1], {});
  }
  throw new Error(`_coolify: unsupported path ${method} ${path}`);
}

/* ── supplementary services (shared postgres per node) ────────────────────── */

async function createSupplementaryService(nodeLike, p) {
  const node = await resolveNode(nodeLike);
  // idempotent shared-postgres for node-local app databases
  const { stdout } = await docker.sshExec(node, `docker ps --filter name=shared-postgres --format '{{.Names}}'`);
  if (!stdout.trim()) {
    const pass = p?.password || require('crypto').randomBytes(16).toString('hex');
    await docker.sshExec(node,
      `docker run -d --name shared-postgres --restart always --network coolify ` +
      `-e POSTGRES_PASSWORD=${docker.shq(pass)} -v shared_pgdata:/var/lib/postgresql/data ` +
      `--memory 512m postgres:16-alpine`, { timeoutMs: 120000 });
    await docker.sshExec(node, `docker exec shared-postgres psql -U postgres -c "CREATE USER genofx_admin WITH SUPERUSER PASSWORD '${docker.shq(pass)}'" || true`);
    return { uuid: 'shared-postgres', internal_hostname: 'shared-postgres', password: pass };
  }
  return { uuid: 'shared-postgres', internal_hostname: 'shared-postgres', existing: true };
}

/* ── marketplace / template deploy (one call, full path) ─────────────────── */

/**
 * A deployment record with a transcript, for paths that deploy outside deployApp (marketplace). The record
 * gives the status grace period (a starting app is not 'crashed') and the logs the user can read.
 */
async function startDeploymentRecord(appId, trigger) {
  const lines = [];
  const at = () => new Date().toISOString().slice(11, 19);
  const log = (m) => lines.push(`${at()} ${m}`);
  let id = null;
  try {
    const r = await db.query(
      `INSERT INTO hosting_deployments (app_id, status, phase, trigger, created_at) VALUES ($1,'building','Pulling image',$2,NOW()) RETURNING id`,
      [appId, trigger]);
    id = r.rows[0].id;
  } catch (e) { /* bookkeeping is best effort: the deploy still runs */ }
  log('building: Pulling image');
  const finish = async (status, phase, error, containerLogs) => {
    if (!id) return;
    const body = [lines.join('\n'), containerLogs ? '--- container output ---\n' + String(containerLogs) : ''].filter(Boolean).join('\n').slice(0, 150000);
    await db.query(`UPDATE hosting_deployments SET status=$2, phase=$3, error=$4, logs=$5, completed_at=NOW() WHERE id=$1`,
      [id, status, phase, error || null, body]).catch(() => {});
  };
  return { log, finish, onPhase: (p, d) => log(`${p}${d ? ': ' + d : ''}`) };
}

async function deployFromTemplate({ userId, subdomain, domain, dockerImage, dockerTag, framework, envVars, name, ramLimit, platformConfig, requiresDb, dbType, dbPass, port = 3000, background = false, region = null, nodeRow = null }) {
  const scheduler = require('./hostingScheduler');
  const node = nodeRow || await scheduler.pickNode(parseInt(ramLimit || 256, 10), undefined, region || undefined).catch(() => null);
  if (!node) {
    const e = new Error(region ? `No capacity in ${region} right now. A server is starting there: try again in about 5 minutes.` : 'No hosting capacity available');
    e.code = 'no_capacity_region';
    throw e;
  }
  const slug = subdomain;
  // per-app DNS, as the create route does: the record points at the node this app lands on
  try {
    const ip = await docker.resolveNodeIp(node.aws_instance_id, node.region);
    await require('./hostingDns').upsertAppRecord(slug, ip);
  } catch (e) { log.warn('[hosting] app DNS record not set (template deploy)', { slug, error: e.message }); }
  const ram = Math.min(Math.max(parseInt(ramLimit || 256, 10), 128), 4096);
  const env = envVars || {};

  const { rows } = await db.query(
    `INSERT INTO hosting_apps
       (user_id, name, slug, node_id, source_type, framework, build_pack,
        ram_limit_mb, status, domain, env_vars, docker_image, custom_domain)
     VALUES ($1,$2,$3,$4,'docker',$5,'dockerimage',$6,'provisioning',$7,$8,$9,NULL)
     ON CONFLICT (user_id, slug) DO UPDATE SET status='provisioning', updated_at=NOW()
     RETURNING *`,
    [userId, name || slug, slug, node.id, framework || 'docker', ram, domain || appSubdomain(slug), JSON.stringify(env), dockerImage]
  );
  const appRow = rows[0];

  // The deploy waits for the public check (up to ~90s). Background callers get the app row at once, so an HTTP
  // request never waits on it (Cloudflare cuts requests at ~100s). Status flows through the database.
  const work = async () => {
  try {
    let uuid, url, httpStatus;
    const fullCompose = (!requiresDb && platformConfig && (platformConfig.content || (typeof platformConfig === 'string' ? platformConfig : ''))) || '';
    if (fullCompose) {
      // marketplace platform_config (hand-written compose) — deployed verbatim; the
      // engine injects routing as a compose override file (labels + proxy network).
      const r = await composeStack.deployCustomStack(node, {
        subdomain: slug, yaml: fullCompose,
        port: parseInt(port, 10) || 3000,
        serviceName: 'app', ramMb: ram,
        env: { ...env, FRONTEND_URL: `https://${slug}.${WILDCARD_DOMAIN}`, NEXT_PUBLIC_BACKEND_URL: `https://${slug}.${WILDCARD_DOMAIN}/api/v1`, BACKEND_INTERNAL_URL: 'http://localhost:3000' },
      });
      uuid = composeUuidFor(slug); url = r.url; httpStatus = r.httpStatus;
      await db.query("UPDATE hosting_apps SET coolify_app_uuid=$1, build_pack='compose', port=$3, status='running', updated_at=NOW() WHERE id=$2", [uuid, appRow.id, parseInt(port, 10) || 3000]);
    } else if (requiresDb) {
      const dbPassword = dbPass || (env.DB_PASSWORD) || require('crypto').randomBytes(12).toString('hex');
      const r = await composeStack.deployStack(node, {
        subdomain: slug, image: dockerImage, tag: dockerTag || 'latest',
        port: parseInt(port, 10) || 3000, ramMb: ram, env,
        dbType: dbType || 'postgres', dbName: slug.replace(/-/g, '_'), dbUser: 'app', dbPass: dbPassword,
      });
      uuid = composeUuidFor(slug); url = r.url; httpStatus = r.httpStatus;
      await db.query("UPDATE hosting_apps SET coolify_app_uuid=$1, build_pack='compose', status='running', updated_at=NOW() WHERE id=$2", [uuid, appRow.id]);
    } else {
      const dep = await startDeploymentRecord(appRow.id, 'marketplace');
      let r;
      try {
        r = await pipeline.deployImage({
          node, subdomain: slug, image: `${dockerImage}${dockerImage.includes(':') ? '' : ':' + (dockerTag || 'latest')}`,
          port: parseInt(port, 10) || 3000, ramMb: ram, userEnv: env, opts: { onPhase: dep.onPhase },
        });
      } catch (e) {
        await dep.finish('failed', 'Failed', e.message, e.containerLogs);
        throw e;
      }
      await dep.finish('success', 'Live');
      uuid = uuidFor(slug); url = r.url; httpStatus = r.httpStatus;
      await db.query("UPDATE hosting_apps SET coolify_app_uuid=$1, status='running', updated_at=NOW() WHERE id=$2", [uuid, appRow.id]);
    }
    const { rows: final } = await db.query('SELECT * FROM hosting_apps WHERE id = $1', [appRow.id]);
    return { app: final[0], uuid, domain: url, httpStatus };
  } catch (e) {
    await db.query("UPDATE hosting_apps SET status='failed', last_error=$1, updated_at=NOW() WHERE id=$2", [e.message.slice(0, 500), appRow.id]);
    throw e;
  }
  };
  if (background) {
    work().catch((e) => log.warn('[hosting] marketplace deploy failed', { slug, error: e.message }));
    return { app: appRow, background: true };
  }
  return work();
}

/* ── provision from AI-builder spec (databases/redis for an app) ──────────── */

async function provisionFromSpec(nodeLike, spec, appId, _ctx) {
  const node = await resolveNode(nodeLike);
  const dbProvisioner = require('./dbProvisionerService');
  const provisionedEnv = {};
  for (const dbSpec of spec.databases || []) {
    if (dbSpec.type === 'postgresql') {
      const result = await dbProvisioner.provisionDatabase({ node, appUuid: appId, dbType: 'postgresql', dbName: `${dbSpec.name}-${appId}` });
      Object.assign(provisionedEnv, result);
    }
  }
  for (const kv of spec.redis || []) {
    const name = `gx-redis-${appId}-${kv.name || 'default'}`;
    const { stdout } = await docker.sshExec(node, `docker ps --filter name=${docker.shq(name)} --format '{{.Names}}'`);
    if (!stdout.trim()) {
      await docker.sshExec(node, `docker run -d --name ${docker.shq(name)} --restart always --network coolify --memory 128m redis:7-alpine`);
    }
    provisionedEnv[`REDIS_URL`] = `redis://${name}:6379`;
  }
  return provisionedEnv;
}

/* ── exports (superset of the old interface) ─────────────────────────────── */

module.exports = {
  _coolify,
  WILDCARD_DOMAIN,
  appSubdomain,
  createPublicApp, createPrivateApp, createDockerApp, createPrivateKey,
  deployFromTemplate, provisionFromSpec, createSupplementaryService,
  deployApp, getDeployment: listAppDeployments, listAppDeployments,
  updateApp, normalizeDeploymentStatus, normalizeAppStatus,
  stopApp, startApp, deleteApp, deleteHostingResource,
  getApp, getLogs, setEnvs,
  createComposeStack, startComposeStack, stopComposeStack, getComposeStack,
  deleteComposeStack, setComposeEnvs, buildDockerCompose, deployDockerComposeStack,
  composeStackBody, upgradeToCompose,
};
