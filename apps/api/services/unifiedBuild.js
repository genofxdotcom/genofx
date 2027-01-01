const FN = require('../config/functionDefaults');
/**
 * unifiedBuild - ONE build service for everything that needs a build before it can run:
 *   Pages sites  (static output of a framework build)   -> uploaded to the site's R2 prefix, site goes live
 *   Functions    (a handler + its npm dependencies)      -> bundled into one file, deployed to Lambda
 * (Hosting builds inside its own container platform; it does not need this.)
 *
 * Replaces the old "commit a GitHub Actions workflow into the user's repo" path, which: only worked for GitHub,
 * ran on the user's Actions minutes, put build logs outside GenofX, and modified the user's repository.
 * Now: an ephemeral Fargate Spot task (docker/build-runner) clones -> installs -> builds -> uploads the artifact to R2
 * -> calls back; we finalize the deploy here. GitHub and GitLab, logs streamed into builds.logs, minutes metered.
 */
'use strict';
const db = require('../config/db');
// the favicon of a site or a function, shown in its list (see faviconDataUrl)
db.query('ALTER TABLE user_sites ADD COLUMN IF NOT EXISTS icon_data TEXT').catch(() => {});
db.query('ALTER TABLE user_functions ADD COLUMN IF NOT EXISTS icon_data TEXT').catch(() => {});
const { log } = require('../utils/logger');
const { S3Client, ListObjectsV2Command, GetObjectCommand, DeleteObjectsCommand } = require('@aws-sdk/client-s3');
const { INFRA } = require('../config/plans');

const s3 = () => new S3Client({ region: 'auto', endpoint: INFRA.r2_endpoint, forcePathStyle: true,
  credentials: { accessKeyId: process.env.R2_ACCESS_KEY_ID || '', secretAccessKey: process.env.R2_SECRET_ACCESS_KEY || '' } });
const BUCKET = () => INFRA.r2_bucket || 'genofx-storage';

const providerOf = (gitUrl) => (/gitlab\.com/i.test(gitUrl || '') ? 'gitlab' : 'github');
const cloneUrl = (gitUrl) => {
  const u = String(gitUrl || '').trim().replace(/\/+$/, '');
  if (!u) return '';
  return /\.git$/.test(u) ? u : `${u}.git`;
};

/** The user's OAuth/app token for the provider (refreshed if it expired). '' = public clone. */
async function tokenFor(userId, provider) {
  const table = provider === 'gitlab' ? 'gitlab_connections' : 'github_connections';
  let r;
  try { r = await db.query(`SELECT id, access_token, refresh_token, token_expires_at FROM ${table} WHERE user_id=$1 AND is_active=true ORDER BY is_default DESC, connected_at DESC LIMIT 1`, [userId]); }
  catch (e) { if (e.code !== '42703') throw e; r = await db.query(`SELECT id, access_token FROM ${table} WHERE user_id=$1 AND is_active=true ORDER BY is_default DESC, connected_at DESC LIMIT 1`, [userId]); }
  const conn = r.rows[0];
  if (!conn) return '';
  if (conn.refresh_token && conn.token_expires_at && new Date(conn.token_expires_at).getTime() < Date.now() + 5 * 60_000) {
    const git = require('./gitRepoService');
    const fresh = provider === 'gitlab' ? await git.refreshGitlabToken(conn) : await git.refreshGithubToken(conn);
    return fresh.access_token || '';
  }
  return conn.access_token || '';
}

/**
 * A site's build command. "npm run X" runs only when package.json defines script X. A plain static repo
 * (no build script, e.g. HTML files) is served as it is, instead of failing with "Missing script".
 */
function siteBuildCommand(cmd) {
  const c = cmd == null ? 'npm run build' : String(cmd);
  const m = /^npm run ([A-Za-z0-9:_-]+)$/.exec(c.trim());
  if (!m) return c;
  const name = m[1];
  return `if grep -q '"${name}"[[:space:]]*:' package.json 2>/dev/null; then ${c.trim()}; else echo "no '${name}' script in package.json: serving the output folder as it is"; fi`;
}

/** Build settings of a target (also used to re-run a Spot-interrupted build identically). */
async function specFor(row) {
  if (row.target_type === 'site') {
    const s = (await db.query(`SELECT * FROM user_sites WHERE id=$1`, [row.target_id])).rows[0] || {};
    return { installCommand: s.install_command || null, buildCommand: siteBuildCommand(s.build_command), outputDir: s.output_dir == null ? 'dist' : s.output_dir };
  }
  if (row.target_type === 'function') {
    const f = (await db.query(`SELECT * FROM user_functions WHERE id=$1`, [row.target_id])).rows[0] || {};
    return { buildCommand: '', functionEntry: f.entry_file || '' };
  }
  return {};
}

/** Pages: build a git-linked site. Returns { build, deployment }. */
async function startSiteBuild(userId, site) {
  if (!site.git_url) throw Object.assign(new Error('This site is not connected to a git repository.'), { status: 400 });
  const provider = providerOf(site.git_url);
  const token = await tokenFor(userId, provider);
  const depId = require('uuid').v4();
  await db.query(`INSERT INTO site_deployments (id, site_id, user_id, status) VALUES ($1,$2,$3,'queued')`, [depId, site.id, userId]);
  await db.query(`UPDATE user_sites SET status='deploying', updated_at=NOW() WHERE id=$1`, [site.id]);
  try {
    // Plain static repo (no build command) -> the runner just uploads the folder.
    const build = await require('./fargateBuildService').startBuild({
      userId, projectId: null, gitUrl: cloneUrl(site.git_url), branch: site.branch || 'main', token, provider,
      installCommand: site.install_command || null, buildCommand: siteBuildCommand(site.build_command),
      outputDir: site.output_dir == null ? 'dist' : String(site.output_dir).replace(/^\/+/, ''), mode: 'static', rootDir: site.root_dir || '',
      target: { type: 'site', id: site.id }, deploymentId: depId,
      buildEnv: typeof site.env_vars === 'string' ? (() => { try { return JSON.parse(site.env_vars); } catch { return {}; } })() : (site.env_vars || {}),
    });
    await db.query(`UPDATE site_deployments SET status='building', build_id=$2 WHERE id=$1`, [depId, build.buildId]);
    await db.query(`UPDATE user_sites SET last_build_id=$2 WHERE id=$1`, [site.id, build.buildId]).catch(() => {});
    return { build, deployment: { id: depId, status: 'building' } };
  } catch (e) {
    await db.query(`UPDATE site_deployments SET status='failed', error=$2, completed_at=NOW() WHERE id=$1`, [depId, e.message]);
    await db.query(`UPDATE user_sites SET status='deploy_failed' WHERE id=$1`, [site.id]);
    throw e;
  }
}

/** Functions: build (bundle with npm deps) a git-linked function. */
async function startFunctionBuild(userId, func) {
  if (!func.git_url) throw Object.assign(new Error('This function is not connected to a git repository.'), { status: 400 });
  const provider = providerOf(func.git_url);
  const token = await tokenFor(userId, provider);
  await db.query(`UPDATE user_functions SET status='building', updated_at=NOW() WHERE id=$1`, [func.id]);
  try {
    const build = await require('./fargateBuildService').startBuild({
      userId, projectId: null, gitUrl: cloneUrl(func.git_url), branch: func.branch || 'main', token, provider,
      buildCommand: '', outputDir: '', mode: 'auto', rootDir: func.root_dir || '', functionEntry: func.entry_file || '',
      target: { type: 'function', id: func.id },
    });
    return { build };
  } catch (e) {
    // a function that is already live keeps serving its last good version; only a never-deployed one goes to error
    await db.query(`UPDATE user_functions SET status = CASE WHEN lambda_arn IS NULL THEN 'error' ELSE 'active' END, last_error=$2 WHERE id=$1`, [func.id, e.message]);
    throw e;
  }
}

async function listArtifact(prefix) {
  const out = []; let token;
  do {
    const r = await s3().send(new ListObjectsV2Command({ Bucket: BUCKET(), Prefix: prefix, ContinuationToken: token }));
    for (const o of r.Contents || []) out.push(o.Key);
    token = r.IsTruncated ? r.NextContinuationToken : undefined;
  } while (token);
  return out;
}
async function getObject(key) { const o = await s3().send(new GetObjectCommand({ Bucket: BUCKET(), Key: key })); return Buffer.from(await o.Body.transformToByteArray()); }
/** The runner uploads ONE tarball (artifact.tar) to a presigned URL. -> [{path, content:Buffer}] */
async function readArtifact(prefix) {
  const tar = await getObject(prefix + 'artifact.tar');
  return require('./repoImport').untar(tar)
    .map((e) => ({ path: e.path.replace(/^\.\//, ''), content: Buffer.from(e.data) }))
    .filter((f) => f.path && !f.path.endsWith('/') && !/(^|\/)\.\.(\/|$)/.test(f.path));   // no path traversal out of the site
}
async function dropArtifact(keys) {
  for (let i = 0; i < keys.length; i += 1000) await s3().send(new DeleteObjectsCommand({ Bucket: BUCKET(), Delete: { Objects: keys.slice(i, i + 1000).map((Key) => ({ Key })), Quiet: true } })).catch(() => {});
}

/** Worker project artifact (worker.js + worker.json + assets/) -> Lambda via the worker runtime: bindings provisioned, assets embedded. */
async function deployWorkerArtifact(func, files, commit, buildId) {
  const cfgFile = files.find((f) => f.path === 'worker.json');
  const mainFile = files.find((f) => f.path === 'worker.js');
  const rc = JSON.parse(cfgFile.content.toString('utf8'));
  const bnd = rc.bindings || {};
  const wranglerCfg = {
    d1_databases: bnd.d1 || [], kv_namespaces: bnd.kv || [], r2_buckets: bnd.r2 || [], secrets: bnd.secrets || [],
    queues: { producers: bnd.queues || [] }, services: bnd.services || [], vars: bnd.vars || {},
    triggers: { crons: bnd.crons || [] },
  };
  const bp = require('./bindingProvisioner');
  const prepared = bp.hasBindings(wranglerCfg) ? await bp.prepare(func.user_id, wranglerCfg, func.id) : { config: wranglerCfg };
  let assets = null;
  if (rc.assets) {
    const pages = require('./pagesService');
    const LIMIT = 8 * 1024 * 1024;
    let total = 0;
    const map = {};
    for (const f of files.filter((x) => x.path.startsWith('assets/'))) {
      const rel = f.path.slice('assets/'.length);
      if (Buffer.from(f.content.toString('utf8'), 'utf8').equals(f.content) === false) throw new Error(`binary asset "${rel}" is not supported yet (text assets only)`);
      total += f.content.length;
      if (total > LIMIT) throw new Error('assets exceed 8 MB; trim the assets folder');
      map['/' + rel] = { t: pages.guessMimeType(rel), b: f.content.toString('base64') };
    }
    assets = { files: map, notFound: rc.assets.not_found_handling, runFirst: rc.assets.run_worker_first };
  }
  // D1 migrations before the new code goes live: a failing migration stops this deploy and the previous version keeps serving
  const mig = await require('./d1Migrations').applyAll(func.user_id, prepared.config.d1_databases, files);
  if (mig.applied.length) {
    log.info('[unifiedBuild] d1 migrations applied', { fn: func.slug, applied: mig.applied });
    if (buildId) await db.query(`UPDATE builds SET logs = COALESCE(logs,'') || $2 WHERE id=$1`, [buildId, `\nD1 migrations applied to ${mig.database}: ${mig.applied.join(', ')}\n`]).catch(() => {});
  }
  const src = require('./workerRuntime').buildWorkerSource(mainFile.content.toString('utf8'), prepared.config, assets);
  const jwt = require('jsonwebtoken');
  const serviceToken = jwt.sign({ sub: func.user_id, scope: 'function_bindings', function_id: func.id, type: 'service' },
    require('../utils/requireSecret').getAuthJwtSecret(), { expiresIn: '365d' });
  const env = typeof func.env_vars === 'string' ? JSON.parse(func.env_vars || '{}') : (func.env_vars || {});
  // Workers get Cloudflare's default CPU budget (30 s). The 1 s default of plain functions is far too short for a Worker that calls bindings.
  const dep = await require('./lambdaDeployService').deployFunction({ functionId: func.id, userId: func.user_id, code: src, envVars: env,
    config: { timeout: FN.timeoutSeconds(func.timeout_ms), memory: FN.memoryMb(func.memory_mb) }, userToken: serviceToken });
  const crons = prepared.config.triggers && prepared.config.triggers.crons;
  if (crons && crons.length) await require('./workerCrons').syncCrons(func.user_id, { id: func.id, cron_rules: null }, crons, dep.lambdaArn).catch((e) => log.warn('[unifiedBuild] cron sync failed', { fn: func.id, error: e.message }));
  await db.query(`ALTER TABLE user_functions ADD COLUMN IF NOT EXISTS wrangler_config JSONB`).catch(() => {});
  await db.query(`UPDATE user_functions SET wrangler_config=$2 WHERE id=$1`, [func.id, JSON.stringify(rc)]).catch(() => {});
  await db.query(`UPDATE user_functions SET status='active', lambda_arn=COALESCE($2, lambda_arn), code=$3, last_error=NULL, updated_at=NOW() WHERE id=$1`,
    [func.id, dep && dep.lambdaArn, `// worker project ${func.git_url}@${func.branch || 'main'}${commit ? ' (' + commit + ')' : ''}: ${mainFile.content.length} bytes`]);
  return { url: `https://function.genofx.com/${func.id}` };
}

/**
 * Pages functions: the site's repository has a functions/ folder. The runner bundled it into one worker; this deploys
 * that worker as the site's edge function (a hidden function named <slug>-edge) and links it to the site's /api/*.
 * A function the user linked by hand is never replaced: the build says so and stops.
 */
async function deployEdgeFunction(site, buildId, commit, mainFile, cfgFile) {
  const slug = `${site.slug}-edge`;
  let func = null;
  if (site.api_function_id) {
    func = (await db.query(`SELECT * FROM user_functions WHERE id::text=$1 AND user_id=$2`, [String(site.api_function_id), site.user_id])).rows[0] || null;
    if (func && func.slug !== slug) throw new Error(`this site serves your function "${func.name}" on /api/*. Remove that link, or remove the functions/ folder.`);
  }
  if (!func) {
    func = (await db.query(
      `INSERT INTO user_functions (user_id, name, slug, runtime, code, env_vars, route, cron, memory_mb, timeout_ms, status, git_url, public_hostname)
       VALUES ($1,$2,$3,'javascript','','{}',NULL,NULL,128,3000,'deploying',$4,NULL)
       ON CONFLICT (user_id, slug) DO UPDATE SET status='deploying', git_url=$4, updated_at=NOW() RETURNING *`,
      [site.user_id, `${site.name} edge functions`.slice(0, 80), slug, site.git_url])).rows[0];
  }
  await db.query(`UPDATE user_functions SET status='deploying' WHERE id=$1`, [func.id]);
  await deployWorkerArtifact(func, [
    { path: 'worker.js', content: mainFile.content },
    { path: 'worker.json', content: cfgFile.content },
  ], commit, buildId);
  await db.query(`UPDATE user_sites SET api_function_id=$2 WHERE id=$1`, [site.id, func.id]);
  return func.id;
}

/** Called by the build callback when a targeted build ends. Never throws (the callback must answer). */
/**
 * Does the new version serve what its pages ask for? Checks the home page and each local script and stylesheet
 * through the public address (the preview of the new deployment): status 200, and the right type (JavaScript for
 * scripts, CSS for stylesheets). Retries for a few seconds (the router may need a moment). Returns { ok, message }.
 */
async function verifyServedSite(base, files) {
  const idx = files.find((x) => /^(\.\/)?index\.html?$/i.test(x.path));
  if (!idx) return { ok: true };
  const html = idx.content.toString('utf8');
  const refs = [];
  for (const m of html.matchAll(/<script\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/gi)) refs.push(m[1]);
  for (const m of html.matchAll(/<link\b[^>]*>/gi)) {
    const tag = m[0];
    const href = (tag.match(/\bhref\s*=\s*["']([^"']+)["']/i) || [])[1];
    if (href && /rel\s*=\s*["'][^"']*(stylesheet|modulepreload|preload)/i.test(tag)) refs.push(href);
  }
  const local = [...new Set(refs.filter((u) => !/^(https?:)?\/\/|^data:/i.test(u)))];
  let last = '';
  for (let attempt = 1; attempt <= 8; attempt++) {
    const problems = [];
    const home = await fetch(base + '/', { redirect: 'manual' }).catch(() => null);
    if (!home || home.status !== 200) problems.push(`the home page answered ${home ? home.status : 'nothing'}`);
    for (const u of local) {
      const p = u.split(/[?#]/)[0];
      const r = await fetch(new URL(p.replace(/^\/+/, ''), base + '/').toString(), { redirect: 'manual' }).catch(() => null);
      if (!r || r.status !== 200) { problems.push(`${p} answered ${r ? r.status : 'nothing'}`); continue; }
      const ct = r.headers.get('content-type') || '';
      if (/\.m?js$/i.test(p) && !/javascript/i.test(ct)) problems.push(`${p} is served as ${ct || 'no type'}, not JavaScript`);
      if (/\.css$/i.test(p) && !/text\/css/i.test(ct)) problems.push(`${p} is served as ${ct || 'no type'}, not CSS`);
      await r.arrayBuffer().catch(() => {});
    }
    if (!problems.length) return { ok: true, checked: local.length + 1 };
    last = problems.join('; ');
    await new Promise((res) => setTimeout(res, 4000));
  }
  return { ok: false, message: `The new version does not serve its files: ${last}. The previous version is still live. Check the output folder and the build command.` };
}

/**
 * The site's favicon, from its own files: the icon the home page links to, else favicon.ico / .png / .svg at the root.
 * Returned as a data URL (at most 32 KB), so the list can show it without another request. null when there is none.
 * `files` are { path, content } with paths relative to the site root.
 */
function faviconDataUrl(files) {
  const byPath = new Map(files.map((f) => [f.path.replace(/^\.\//, ''), f]));
  let target = null;
  const idx = byPath.get('index.html');
  if (idx) {
    const link = (idx.content.toString('utf8').match(/<link\b[^>]*rel\s*=\s*["'][^"']*icon[^"']*["'][^>]*>/i) || [])[0];
    const href = link && ((link.match(/href\s*=\s*["']([^"']+)["']/i) || [])[1]);
    if (href && !/^(https?:)?\/\/|^data:/i.test(href)) target = href.replace(/^\.?\/+/, '').split(/[?#]/)[0];
  }
  if (!target || !byPath.has(target)) target = ['favicon.ico', 'favicon.png', 'favicon.svg'].find((p) => byPath.has(p)) || null;
  if (!target) return null;
  const f = byPath.get(target);
  if (!f || f.content.length > 32 * 1024) return null;
  const type = /\.svg$/i.test(target) ? 'image/svg+xml' : /\.png$/i.test(target) ? 'image/png' : /\.jpe?g$/i.test(target) ? 'image/jpeg' : 'image/x-icon';
  return `data:${type};base64,${f.content.toString('base64')}`;
}

/** Files that must never be published: credentials, env files, git and dependency folders. */
const SECRET_PATH = /(^|\/)(\.env(\..*)?|\.dev\.vars|\.npmrc|\.netrc|id_(rsa|ed25519)[^/]*|[^/]+\.(pem|key)|\.git|\.github|node_modules)(\/|$)/;

/** Pages: the repository's D1 migrations, against the database of the wrangler config (same engine as Workers). */
async function applyPagesMigrations(site, genofx) {
  const cfgF = genofx.find((x) => x.path === '__genofx/config.json');
  log.info('[pages] wrangler config in artifact', { site: site.slug, found: !!cfgF, files: genofx.map((x) => x.path).slice(0, 8) });
  if (!cfgF) return null;
  const cfg = JSON.parse(cfgF.content.toString('utf8'));
  const bnd = cfg.bindings || {};
  log.info('[pages] declared bindings', { site: site.slug, d1: (bnd.d1 || []).length, kv: (bnd.kv || []).length, r2: (bnd.r2 || []).length, secrets: (bnd.secrets || []).length });
  const bp = require('./bindingProvisioner');
  // Everything the wrangler file declares is provisioned for the site (the same rules as a Worker):
  // D1 databases by name (uuid id), KV namespaces, R2 bucket folders, and declared secrets (checked, listed as pending).
  const config = { d1_databases: bnd.d1 || [], kv_namespaces: bnd.kv || [], r2_buckets: bnd.r2 || [], secrets: bnd.secrets || [] };
  const prepared = bp.hasBindings(config) || config.secrets.length ? await bp.prepare(site.user_id, config, site.id) : { config, provisioned: [] };
  // keep the declared bindings with the site, so the dashboard lists them (Secrets, Storage, KV, Database)
  await db.query(`ALTER TABLE user_sites ADD COLUMN IF NOT EXISTS wrangler_config JSONB`).catch(() => {});
  await db.query(`UPDATE user_sites SET wrangler_config=$2 WHERE id=$1`, [site.id, JSON.stringify({ bindings: { d1: prepared.config.d1_databases, kv: prepared.config.kv_namespaces, r2: prepared.config.r2_buckets, secrets: prepared.config.secrets || [] } })]).catch(() => {});
  const migrations = genofx.filter((x) => /^__genofx\/migrations\/[^/]+\.sql$/.test(x.path)).map((x) => ({ path: 'migrations/' + x.path.split('/').pop(), content: x.content }));
  const d1 = prepared.config.d1_databases || [];
  const database = d1[0] ? (d1[0].database_name || d1[0].binding) : null;
  if (!migrations.length) return { database, applied: [], skipped: [], provisioned: prepared.provisioned || [] };
  const r = await require('./d1Migrations').applyAll(site.user_id, d1.map((d) => ({ ...d })), migrations);
  return { ...r, provisioned: prepared.provisioned || [] };
}

/** Finish a build, then report a push-triggered build's commit status (never throws into the build). */
/**
 * index.html problems that make a site blank in the browser, found before it goes live:
 *  - a script that loads a source file (.jsx, .tsx, .ts, .vue, .svelte): browsers cannot run it
 *  - a local script that is not in the deploy at all
 * Returns the message to show the user, or null.
 */
function sourceEntryProblem(files) {
  const idx = files.find((x) => /^(\.\/)?index\.html?$/i.test(x.path));
  if (!idx) return null;
  const html = idx.content.toString('utf8');
  const srcs = [...html.matchAll(/<script\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/gi)].map((m) => m[1])
    .filter((u) => !/^(https?:)?\/\//i.test(u) && !/^data:/i.test(u));
  const SOURCE = /\.(jsx|tsx|ts|mts|vue|svelte)(\?.*)?$/i;
  const sourceFiles = srcs.filter((u) => SOURCE.test(u));
  if (sourceFiles.length) {
    return `index.html loads source files (${sourceFiles.join(', ')}). A browser cannot run them, so the page would stay blank. Set the build command (for example npm run build) and the output folder it writes (for example dist).`;
  }
  const have = new Set(files.map((f) => f.path.replace(/^\.\//, '')));
  const missing = srcs.map((u) => u.split(/[?#]/)[0].replace(/^\/+/, '').replace(/^\.\//, '')).filter((p) => p && !have.has(p));
  if (missing.length) {
    return `index.html loads files that are not in the deploy: ${missing.join(', ')}. Check the output folder and the build command.`;
  }
  return null;
}

async function finalize(buildId, opts = {}) {
  const out = await finalizeInner(buildId, opts);
  await require('./gitAutoDeploy').reportBuild(buildId, opts.status, opts.error).catch((e) => log.warn('[unifiedBuild] commit status report failed', { buildId, error: e.message }));
  return out;
}

async function finalizeInner(buildId, { status, error, durationSeconds, commit } = {}) {
  const b = (await db.query(`SELECT * FROM builds WHERE id=$1`, [buildId])).rows[0];
  if (!b || !b.target_type) return null;

  // BILL THE BUILD MINUTES — the single completion point for every build type
  // (pages git builds, function builds, build-service projects). Real duration,
  // free-tier aware, idempotent per build (a build finalizes exactly once).
  if (durationSeconds > 0 && !b.billed_minutes) {
    try {
      await require('./creditService').meterAndCharge(b.user_id, 'build_minutes', Math.max(1, Math.ceil(durationSeconds / 60)));
      await db.query('UPDATE builds SET billed_minutes=TRUE WHERE id=$1', [buildId]).catch(() => {});
    } catch (e) { log.warn('[unifiedBuild] build-minute billing failed (non-fatal)', { buildId, error: e.message }); }
  }
  const prefix = `builds/${b.user_id}/${b.project_id || 'adhoc'}/${buildId}/`;
  const tail = String(b.logs || '').slice(-1500);
  try {
    if (b.target_type === 'site') {
      const site = (await db.query(`SELECT * FROM user_sites WHERE id=$1`, [b.target_id])).rows[0];
      if (!site) return null;
      if (status !== 'success') {
        await db.query(`UPDATE site_deployments SET status='failed', error=$2, duration_seconds=$3, completed_at=NOW() WHERE id=$1`, [b.deployment_id, error || 'build failed', durationSeconds || null]);
        await db.query(`UPDATE user_sites SET status='deploy_failed', updated_at=NOW() WHERE id=$1`, [site.id]);
        return { ok: false };
      }
      await db.query(`UPDATE builds SET phase='deploying' WHERE id=$1`, [buildId]).catch(() => {});
      const pages = require('./pagesService');
      const artifact = await readArtifact(prefix);
      // __genofx/ is private (migrations and the wrangler config): applied below, never published
      const genofx = artifact.filter((x) => x.path.startsWith('__genofx/'));
      // secrets never go public, whatever the output folder (defence in depth with the runner's excludes)
      const files = artifact.filter((x) => !x.path.startsWith('__genofx/') && !SECRET_PATH.test(x.path));
      if (!files.length) throw new Error('the build produced no files');
      // a site needs an entry page: without index.html the URL is a 404 that looks live. Say so instead.
      if (!files.some(x => /^(\.\/)?index\.html?$/i.test(x.path))) {
        const msg = `No index.html in the output folder. Set the output folder to the folder your build writes (for example dist or build), or add an index.html.`;
        await db.query(`UPDATE site_deployments SET status='failed', error=$2, completed_at=NOW() WHERE id=$1`, [b.deployment_id, msg]);
        await db.query(`UPDATE user_sites SET status='deploy_failed', updated_at=NOW() WHERE id=$1`, [site.id]);
        return { ok: false, error: msg };
      }
      // a page that loads source files (a dev index.html: <script src="/src/main.jsx">) is blank in the browser:
      // the browser will not run .jsx/.tsx/.vue. Say so before the site goes live, with the fix.
      const entryProblem = sourceEntryProblem(files);
      if (entryProblem) {
        await db.query(`UPDATE site_deployments SET status='failed', error=$2, completed_at=NOW() WHERE id=$1`, [b.deployment_id, entryProblem]);
        await db.query(`UPDATE user_sites SET status='deploy_failed', updated_at=NOW() WHERE id=$1`, [site.id]);
        return { ok: false, error: entryProblem };
      }
      // Pages functions (functions/ in the repo): deploy the router first. If it fails, the site stays as it was.
      const edgeMain = genofx.find((x) => x.path === '__genofx/pages-functions/worker.js');
      const edgeCfg = genofx.find((x) => x.path === '__genofx/pages-functions/worker.json');
      if (edgeMain && edgeCfg) {
        try {
          await deployEdgeFunction(site, buildId, commit, edgeMain, edgeCfg);
          await db.query(`UPDATE builds SET logs = COALESCE(logs,'') || $2 WHERE id=$1`, [buildId, '\nfunctions/ deployed as the site\'s /api/* edge function\n']).catch(() => {});
        } catch (e) {
          const msg = `functions/ could not be deployed: ${e.message}`;
          await db.query(`UPDATE site_deployments SET status='failed', error=$2, completed_at=NOW() WHERE id=$1`, [b.deployment_id, msg]);
          await db.query(`UPDATE user_sites SET status='deploy_failed', updated_at=NOW() WHERE id=$1`, [site.id]);
          return { ok: false, error: msg };
        }
      }
      // deploys of one site can finish out of order: a build that started earlier must not publish over a newer one that is already live
      const newer = await db.query(`SELECT 1 FROM site_deployments WHERE site_id=$1 AND status='success' AND created_at > (SELECT created_at FROM site_deployments WHERE id=$2)`, [site.id, b.deployment_id]);
      if (newer.rows[0]) {
        await db.query(`UPDATE site_deployments SET status='superseded', error=$2, completed_at=NOW() WHERE id=$1`, [b.deployment_id, 'A newer deployment of this site went live first, so this older build was not published.']);
        log.info('[unifiedBuild] older site build superseded', { site: site.slug, deployment: b.deployment_id });
        return { ok: true, superseded: true };
      }

      // D1 migrations from the repository, applied before the site goes live (a failure keeps the previous site)
      const migrated = await applyPagesMigrations(site, genofx);
      if (migrated && migrated.applied.length) await db.query(`UPDATE builds SET logs = COALESCE(logs,'') || $2 WHERE id=$1`, [buildId, `\nD1 migrations applied to ${migrated.database}: ${migrated.applied.join(', ')}\n`]).catch(() => {});
      for (const f of files) f.contentType = pages.guessMimeType(f.path);
      const keys = await listArtifact(prefix);
      // Isolated deployment: files land in deploys/{id}/, then activate (atomic pointer
      // swap). Old deployments stay for rollback — no more live-dir purge on every deploy.
      // publish to the deployment's preview address first (not live yet), check that it serves its files, then switch
      const up = await pages.uploadSiteFiles({ userId: site.user_id, siteSlug: site.slug, siteId: site.id, deploymentId: b.deployment_id, files, activate: false });
      await db.query(`UPDATE builds SET phase='verifying' WHERE id=$1`, [buildId]).catch(() => {});
      const check = await verifyServedSite(`https://${up.previewSlug}.genofx.page`, files);
      if (!check.ok) {
        await db.query(`UPDATE site_deployments SET status='failed', error=$2, completed_at=NOW() WHERE id=$1`, [b.deployment_id, check.message]);
        await db.query(`UPDATE user_sites SET status = CASE WHEN current_deployment_id IS NULL THEN 'deploy_failed' ELSE 'live' END, updated_at=NOW() WHERE id=$1`, [site.id]);
        log.warn('[unifiedBuild] site not served correctly, not switched', { site: site.slug, deployment: b.deployment_id, reason: check.message });
        return { ok: false, error: check.message };
      }
      await pages.activateDeployment({ siteId: site.id, deploymentId: b.deployment_id, filesCount: files.length, totalBytes: files.reduce((n, f) => n + f.content.length, 0) });
      await db.query(`UPDATE user_sites SET icon_data=$2 WHERE id=$1`, [site.id, faviconDataUrl(files)]).catch(() => {});
      const size = files.reduce((a, f) => a + f.content.length, 0);
      const previewUrl = `https://${up.previewSlug}.genofx.page`;
      await db.query(`UPDATE site_deployments SET status='success', commit_sha=$2, files_uploaded=$3, size_bytes=$4, duration_seconds=$5, url=$6, completed_at=NOW() WHERE id=$1`,
        [b.deployment_id, commit || b.commit_sha || null, files.length, size, durationSeconds || null, `https://${site.slug}.genofx.page`]);
      await db.query(`UPDATE user_sites SET status='live', file_count=$2, storage_bytes=$3, last_deployed_at=NOW(), deploy_url=$4, updated_at=NOW() WHERE id=$1`, [site.id, files.length, size, `https://${site.slug}.genofx.page`]);
      await dropArtifact(keys);
      log.info('[unifiedBuild] deployment live', { site: site.slug, deployment: b.deployment_id, preview: previewUrl });
      log.info('[unifiedBuild] site deployed', { site: site.slug, files: files.length, buildId, up: !!up });
      return { ok: true, url: `https://${site.slug}.genofx.page`, files: files.length };
    }
    if (b.target_type === 'function') {
      const func = (await db.query(`SELECT * FROM user_functions WHERE id=$1`, [b.target_id])).rows[0];
      if (!func) return null;
      if (status !== 'success') {
        await db.query(`UPDATE user_functions SET status = CASE WHEN lambda_arn IS NULL THEN 'error' ELSE 'active' END, last_error=$2, updated_at=NOW() WHERE id=$1`, [func.id, `build failed: ${error || ''}\n${tail}`.slice(0, 2000)]);
        return { ok: false };
      }
      await db.query(`UPDATE builds SET phase='deploying' WHERE id=$1`, [buildId]).catch(() => {});
      const artifact = await readArtifact(prefix);
      if (artifact.some((f) => f.path === 'worker.js')) {
        const w = await deployWorkerArtifact(func, artifact, commit, buildId);
        await dropArtifact(await listArtifact(prefix));
        // a Worker's favicon, from its assets folder (the icon in its list)
        await db.query(`UPDATE user_functions SET icon_data=$2 WHERE id=$1`, [func.id, faviconDataUrl(artifact.filter((x) => x.path.startsWith('assets/')).map((x) => ({ path: x.path.slice(7), content: x.content })))]).catch(() => {});
        log.info('[unifiedBuild] worker project deployed', { fn: func.slug, buildId });
        return { ok: true, url: w.url };
      }
      // Python function: the build marked the artifact genofx_python.json. Zip the source and its packages with the wrapper.
      const pyMark = artifact.find((f) => f.path === 'genofx_python.json');
      if (pyMark) {
        const py = require('./pythonFunction');
        const entry = JSON.parse(pyMark.content.toString('utf8')).entry;
        const zip = await py.buildPythonZip(artifact.filter((f) => f.path !== 'genofx_python.json'), entry);
        const jwtP = require('jsonwebtoken');
        const tokenP = jwtP.sign({ sub: func.user_id, scope: 'function_bindings', function_id: func.id, type: 'service' },
          process.env.AUTH_JWT_SECRET || process.env.SESSION_SECRET || process.env.JWT_SECRET || 'genofx-secret', { expiresIn: '365d' });
        const envP = typeof func.env_vars === 'string' ? JSON.parse(func.env_vars || '{}') : (func.env_vars || {});
        const depP = await require('./lambdaDeployService').deployFromZip({ functionId: func.id, userId: func.user_id, zipBuffer: zip, envVars: envP,
          config: { runtime: py.RUNTIME, handler: py.HANDLER, timeout: FN.timeoutSeconds(func.timeout_ms), memory: FN.memoryMb(func.memory_mb) }, userToken: tokenP });
        await db.query(`UPDATE user_functions SET status='active', lambda_arn=COALESCE($2, lambda_arn), runtime='python', language='python', last_error=NULL, updated_at=NOW() WHERE id=$1`,
          [func.id, depP && depP.lambdaArn]);
        await dropArtifact(await listArtifact(prefix));
        log.info('[unifiedBuild] python function deployed', { fn: func.slug, bytes: zip.length, buildId });
        return { ok: true, url: `https://function.genofx.com/${func.id}` };
      }

      const bundle = artifact.find((f) => f.path === 'bundle.js');
      if (!bundle) throw new Error('the build produced no bundle.js');
      const code = bundle.content.toString('utf8');
      const jwt = require('jsonwebtoken');
      const serviceToken = jwt.sign({ sub: func.user_id, scope: 'function_bindings', function_id: func.id, type: 'service' },
        process.env.AUTH_JWT_SECRET || process.env.SESSION_SECRET || process.env.JWT_SECRET || 'genofx-secret', { expiresIn: '365d' });
      const env = typeof func.env_vars === 'string' ? JSON.parse(func.env_vars || '{}') : (func.env_vars || {});
      const dep = await require('./lambdaDeployService').deployFunction({ functionId: func.id, userId: func.user_id, code, envVars: env,
        config: { bundled: true, timeout: FN.timeoutSeconds(func.timeout_ms), memory: FN.memoryMb(func.memory_mb) }, userToken: serviceToken });
      await db.query(`UPDATE user_functions SET status='active', lambda_arn=COALESCE($2, lambda_arn), code=$3, last_error=NULL, updated_at=NOW() WHERE id=$1`,
        [func.id, dep && dep.lambdaArn, `// built from ${func.git_url}@${func.branch || 'main'}${commit ? ' (' + commit + ')' : ''}: ${code.length} bytes bundled`]);
      await dropArtifact(await listArtifact(prefix));
      log.info('[unifiedBuild] function deployed', { fn: func.slug, bytes: code.length, buildId });
      return { ok: true, url: `https://function.genofx.com/${func.id}` };
    }
  } catch (e) {
    log.error('[unifiedBuild] finalize failed', { buildId, target: b.target_type, error: e.message });
    if (b.target_type === 'site') {
      await db.query(`UPDATE site_deployments SET status='failed', error=$2, completed_at=NOW() WHERE id=$1`, [b.deployment_id, `deploy failed: ${e.message}`]).catch(() => {});
      await db.query(`UPDATE user_sites SET status='deploy_failed' WHERE id=$1`, [b.target_id]).catch(() => {});
    } else if (b.target_type === 'function') {
      await db.query(`UPDATE user_functions SET status = CASE WHEN lambda_arn IS NULL THEN 'error' ELSE 'active' END, last_error=$2 WHERE id=$1`, [b.target_id, `deploy failed: ${e.message}`]).catch(() => {});
    }
    await db.query(`UPDATE builds SET status='failed', error=$2 WHERE id=$1`, [buildId, `deploy failed: ${e.message}`]).catch(() => {});
    return { ok: false, error: e.message };
  }
  return null;
}

/** A build whose task died without calling back stays 'building' forever. Fail it after STUCK_BUILD_MINUTES, through finalize. */
const STUCK_BUILD_MINUTES = 45;
async function reapStuckBuilds() {
  const r = await db.query(
    `SELECT id FROM builds WHERE status IN ('queued','building','requeued') AND target_type IS NOT NULL
     AND created_at < NOW() - ($1::text || ' minutes')::interval`, [String(STUCK_BUILD_MINUTES)]);
  const reason = `build task stopped without reporting back (timed out after ${STUCK_BUILD_MINUTES} min)`;
  for (const row of r.rows) {
    await db.query(`UPDATE builds SET status='failed', error=$2, completed_at=NOW() WHERE id=$1`, [row.id, reason]).catch(() => {});
    await finalize(row.id, { status: 'failed', error: reason }).catch(() => {});
    log.warn('[unifiedBuild] reaped stuck build', { buildId: row.id });
  }
  return r.rows.length;
}
function startStuckBuildReaper() {
  setInterval(() => reapStuckBuilds().catch((e) => log.warn('[unifiedBuild] reaper failed', { error: e.message })), 5 * 60 * 1000).unref();
}

module.exports = { reapStuckBuilds, startStuckBuildReaper, _listForTest: listArtifact, readArtifact, startSiteBuild, startFunctionBuild, finalize, tokenFor, specFor, cloneUrl, providerOf };
