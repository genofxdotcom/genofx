/**
 * Fargate Build Service — Spot-first build runner with on-demand fallback.
 *
 * Model: each build is an EPHEMERAL Fargate task (no always-on worker, no idle cost).
 *   - 0 users / idle  → zero tasks running → $0.
 *   - build arrives   → RunTask on FARGATE_SPOT (preferred). Task clones → installs →
 *                       builds → uploads artifact to R2 → POSTs callback → exits.
 *   - Spot unavailable → automatic retry on on-demand FARGATE (last resort only).
 *   - Spot interrupted mid-build → ECS stops the task; the build is marked interrupted
 *     and re-queued once on on-demand FARGATE (so it always completes).
 *   - high load → ECS runs many tasks in parallel (one per build); no manual scaling.
 *
 * Cost: a 2-min 0.25vCPU/0.5GB Spot task ≈ $0.00006/min. Billed to users at $0.01/min
 *   (hosting_build meter) after 100 free build-minutes/month → margin far above 80%.
 *
 * Spot-first is ALWAYS the top choice; on-demand FARGATE is used ONLY when Spot has no
 * capacity (RunTask capacity failure) — never by default.
 */
const { ECSClient, RunTaskCommand } = require('@aws-sdk/client-ecs');
const db = require('../config/db');
const { log } = require('../utils/logger');
const { v4: uuidv4 } = require('uuid');

const AWS_REGION = process.env.ECS_BUILD_REGION || process.env.AWS_REGION || 'us-east-1';
const BUILD_CLUSTER = process.env.ECS_BUILD_CLUSTER || process.env.ECS_CLUSTER || 'genofx-build';
const BUILD_TASK_DEF = process.env.ECS_BUILD_TASK_DEF || 'genofx-build';
const BUILD_CONTAINER = process.env.ECS_BUILD_CONTAINER || 'build';
const SUBNETS = (process.env.ECS_SUBNETS || '').split(',').map(s => s.trim()).filter(Boolean);
const SECURITY_GROUPS = (process.env.ECS_SECURITY_GROUPS || '').split(',').map(s => s.trim()).filter(Boolean);
const CALLBACK_URL = process.env.BUILD_CALLBACK_URL || 'https://api.genofx.com/api/build/callback';
// SECURITY: the build container runs USER code (npm install scripts, build scripts). It must receive nothing that is
// reusable outside its own build. So it gets (1) a per-build HMAC callback token - valid for this buildId only - instead
// of a shared secret, and (2) one presigned PUT URL for its artifact tarball instead of our storage keys.
// (Before: SESSION_SECRET and the R2 access keys were passed in, readable by any user's postinstall script.)
const crypto = require('crypto');
function signingKey() {
  const k = process.env.BUILD_CALLBACK_SECRET || process.env.SESSION_SECRET;
  if (!k) throw new Error('No build signing key configured (BUILD_CALLBACK_SECRET / SESSION_SECRET)');
  return k;
}
function callbackToken(buildId) { return crypto.createHmac('sha256', signingKey()).update(`build-callback:${buildId}`).digest('hex'); }
function verifyCallback(buildId, token) {
  if (!buildId || !token) return false;
  const a = Buffer.from(callbackToken(String(buildId))); const b = Buffer.from(String(token));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
async function artifactUploadUrl(key) {
  const { S3Client, PutObjectCommand } = require('@aws-sdk/client-s3');
  const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');
  const { INFRA } = require('../config/plans');
  const c = new S3Client({ region: 'auto', endpoint: INFRA.r2_endpoint, forcePathStyle: true, credentials: { accessKeyId: process.env.R2_ACCESS_KEY_ID || '', secretAccessKey: process.env.R2_SECRET_ACCESS_KEY || '' } });
  return getSignedUrl(c, new PutObjectCommand({ Bucket: INFRA.r2_bucket || 'genofx-storage', Key: key, ContentType: 'application/x-tar' }), { expiresIn: 3600 });
}

const ecs = new ECSClient({ region: AWS_REGION });

// Spot-first; on-demand only as a weighted fallback (base:0 so Spot is always tried first).
const SPOT_FIRST_STRATEGY = [
  { capacityProvider: 'FARGATE_SPOT', weight: 4, base: 0 },
  { capacityProvider: 'FARGATE', weight: 1, base: 0 },
];
// Pure on-demand — used ONLY when Spot RunTask returns a capacity failure, or on re-queue
// after a Spot interruption (so the retry can't be interrupted again the same way).
const ON_DEMAND_STRATEGY = [{ capacityProvider: 'FARGATE', weight: 1, base: 1 }];

function buildContainerEnv({ buildId, gitUrl, branch, installCommand, buildCommand, outputDir, nodeVersion, token, provider, artifactPutUrl, mode, rootDir, functionEntry, buildEnv }) {
  return [
    { name: 'BUILD_ENV_JSON', value: JSON.stringify(buildEnv || {}) },
    { name: 'BUILD_MODE', value: mode || 'static' },
    { name: 'ROOT_DIR', value: rootDir || '' },
    { name: 'FUNCTION_ENTRY', value: functionEntry || '' },
    { name: 'BUILD_ID', value: buildId },
    { name: 'GIT_URL', value: gitUrl },
    { name: 'GIT_BRANCH', value: branch || 'main' },
    { name: 'GIT_TOKEN', value: token || '' },
    { name: 'GIT_PROVIDER', value: provider || 'github' },
    ...(installCommand ? [{ name: 'INSTALL_COMMAND', value: installCommand }] : []),
    { name: 'BUILD_COMMAND', value: buildCommand == null ? 'npm run build' : buildCommand },   // '' = no build step (plain static)
    { name: 'OUTPUT_DIR', value: outputDir == null ? 'dist' : outputDir },
    { name: 'NODE_CHOICE', value: String(nodeVersion || '') },   // empty: the runner uses engines.node, else Node 22 (not NODE_VERSION: the task definition may set that)
    { name: 'ARTIFACT_PUT_URL', value: artifactPutUrl },          // presigned, this build's artifact.tar only, 1h
    { name: 'CALLBACK_URL', value: CALLBACK_URL },
    { name: 'CALLBACK_SECRET', value: callbackToken(buildId) },   // HMAC of this buildId (useless for anything else)
  ];
}

async function runTask(strategy, envOverrides) {
  const cmd = new RunTaskCommand({
    cluster: BUILD_CLUSTER,
    taskDefinition: BUILD_TASK_DEF,
    count: 1,
    networkConfiguration: {
      awsvpcConfiguration: {
        subnets: SUBNETS.length ? SUBNETS : undefined,
        securityGroups: SECURITY_GROUPS.length ? SECURITY_GROUPS : undefined,
        assignPublicIp: 'ENABLED',
      },
    },
    capacityProviderStrategy: strategy,
    overrides: {
      containerOverrides: [{ name: BUILD_CONTAINER, environment: envOverrides }],
    },
    tags: [{ key: 'genofx:build', value: envOverrides.find(e => e.name === 'BUILD_ID')?.value || 'x' }],
  });
  return ecs.send(cmd);
}

/**
 * Start a build. Creates a `builds` row, launches a Fargate Spot task (on-demand fallback),
 * returns the build record. The task posts progress to /api/build/callback.
 */
async function startBuild({ userId, projectId, gitUrl, branch, installCommand, buildCommand, outputDir, nodeVersion, token, provider, mode, rootDir, functionEntry, target, deploymentId, buildEnv }) {
  if (!gitUrl) throw new Error('gitUrl required');
  const buildId = uuidv4();
  const artifactPrefix = `builds/${userId}/${projectId || 'adhoc'}/${buildId}/`;

  // Record the build (table created on demand if missing).
  try {
    await db.query(
      `INSERT INTO builds (id, user_id, project_id, status, git_url, branch, source, created_at)
       VALUES ($1,$2,$3,'queued',$4,$5,$6,NOW())`,
      [buildId, userId, projectId || null, gitUrl, branch || 'main', provider || 'github']
    );
  } catch (e) {
    if (e.code === '42P01') {
      await db.query(`CREATE TABLE IF NOT EXISTS builds (
        id UUID PRIMARY KEY, user_id TEXT, project_id TEXT, status TEXT DEFAULT 'queued',
        git_url TEXT, branch TEXT DEFAULT 'main', source TEXT DEFAULT 'github',
        task_arn TEXT, capacity TEXT, logs TEXT, error TEXT, duration_seconds INT,
        artifact_size_bytes BIGINT, interrupted BOOLEAN DEFAULT false,
        created_at TIMESTAMPTZ DEFAULT NOW(), completed_at TIMESTAMPTZ)`);
      await db.query(
        `INSERT INTO builds (id, user_id, project_id, status, git_url, branch, source, created_at)
         VALUES ($1,$2,$3,'queued',$4,$5,$6,NOW())`,
        [buildId, userId, projectId || null, gitUrl, branch || 'main', provider || 'github']
      );
    } else { throw e; }
  }

  if (target || mode || rootDir || deploymentId) {
    await db.query(`UPDATE builds SET target_type=$2, target_id=$3, mode=$4, root_dir=$5, deployment_id=$6, phase='queued' WHERE id=$1`,
      [buildId, target ? target.type : null, target ? String(target.id) : null, mode || 'static', rootDir || null, deploymentId || null]).catch((e) => log.warn('[fargateBuild] target columns', { error: e.message }));
  }
  const artifactPutUrl = await artifactUploadUrl(`${artifactPrefix}artifact.tar`);
  const env = buildContainerEnv({ buildId, gitUrl, branch, installCommand, buildCommand, outputDir, nodeVersion, token, provider, artifactPutUrl, mode, rootDir, functionEntry, buildEnv });

  // 1) Try Spot-first.
  let capacity = 'spot';
  let result;
  try {
    result = await runTask(SPOT_FIRST_STRATEGY, env);
    const failure = result.failures?.[0];
    // Capacity failures surface as task failures (not thrown) — fall back to on-demand.
    if ((!result.tasks || result.tasks.length === 0) && failure) {
      const reason = (failure.reason || '').toLowerCase();
      if (/capacity|spot|insufficient/.test(reason)) {
        log.warn('[fargateBuild] Spot unavailable, falling back to on-demand', { buildId, reason: failure.reason });
        capacity = 'on-demand';
        result = await runTask(ON_DEMAND_STRATEGY, env);
      } else {
        throw new Error(`RunTask failed: ${failure.reason}`);
      }
    }
  } catch (e) {
    // Hard error on Spot attempt → last-resort on-demand retry.
    log.warn('[fargateBuild] Spot RunTask threw, trying on-demand', { buildId, error: e.message });
    capacity = 'on-demand';
    result = await runTask(ON_DEMAND_STRATEGY, env);
  }

  const task = result.tasks?.[0];
  if (!task) {
    const reason = result.failures?.[0]?.reason || 'no task started';
    await db.query(`UPDATE builds SET status='failed', error=$2, completed_at=NOW() WHERE id=$1`, [buildId, reason]).catch(() => {});
    throw new Error(`Build launch failed: ${reason}`);
  }

  await db.query(`UPDATE builds SET status='building', task_arn=$2, capacity=$3 WHERE id=$1`, [buildId, task.taskArn, capacity]).catch(() => {});
  log.info('[fargateBuild] started', { buildId, capacity, taskArn: task.taskArn });
  return { buildId, status: 'building', capacity, taskArn: task.taskArn };
}

/**
 * Re-queue a build after a Spot interruption — forced on-demand so it completes.
 */
async function requeueInterrupted(buildId) {
  const b = await db.query(`SELECT * FROM builds WHERE id=$1`, [buildId]);
  const row = b.rows[0];
  if (!row) throw new Error('build not found');
  await db.query(`UPDATE builds SET interrupted=true, status='requeued' WHERE id=$1`, [buildId]).catch(() => {});
  let token = '';
  try { token = await require('./unifiedBuild').tokenFor(row.user_id, row.source); } catch { /* public repo still works */ }
  const spec = row.target_type ? await require('./unifiedBuild').specFor(row).catch(() => ({})) : {};
  const env = buildContainerEnv({
    buildId, gitUrl: row.git_url, branch: row.branch, provider: row.source,
    artifactPutUrl: await artifactUploadUrl(`builds/${row.user_id}/${row.project_id || 'adhoc'}/${buildId}/artifact.tar`),
    token, mode: row.mode || 'static', rootDir: row.root_dir || '', ...spec,
  });
  const result = await runTask(ON_DEMAND_STRATEGY, env);
  const task = result.tasks?.[0];
  if (!task) throw new Error('requeue RunTask failed: ' + (result.failures?.[0]?.reason || 'unknown'));
  await db.query(`UPDATE builds SET status='building', task_arn=$2, capacity='on-demand' WHERE id=$1`, [buildId, task.taskArn]).catch(() => {});
  return { buildId, status: 'building', capacity: 'on-demand', taskArn: task.taskArn };
}

module.exports = { startBuild, requeueInterrupted, verifyCallback, callbackToken, buildContainerEnv, _artifactUploadUrlForTest: artifactUploadUrl };
