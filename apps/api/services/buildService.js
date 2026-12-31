/**
 * Build Service — EC2 Spot + SQS architecture
 *
 * Flow:
 *   1. User triggers build → message sent to SQS queue
 *   2. EC2 Spot worker(s) poll SQS → pick up build job
 *   3. Worker: git clone → install deps → run build command → upload artifact to R2
 *   4. Worker updates build status in RDS via API callback
 *
 * Spot Interruption Handling:
 *   - Worker listens for 2-min interruption warning via EC2 metadata
 *   - On warning: checkpoint current state (git already cloned, partial artifacts)
 *   - Re-queue the job to SQS with "resume" flag
 *   - ASG launches replacement in different AZ/instance type
 *   - If Spot unavailable for >5min: auto-fallback to on-demand t4g.small
 *
 * Auto-scaling:
 *   - ASG min=0, desired=0, max=5
 *   - Scale-up: SQS ApproximateNumberOfMessages > 0 → desired=1
 *   - Scale-down: 15 min with 0 messages → desired=0
 *   - Zero cost when no builds running
 *
 * Architecture:
 *   API (Lightsail) → SQS queue → EC2 Spot worker(s) → R2 + RDS callback
 */

// The SQS/EC2 queue path is legacy (builds run on Fargate now, services/fargateBuildService.js). Its SDK is NOT a
// dependency, and a top-level require made this whole module - including the build CALLBACK - crash on load.
let _sqs = null;
function sqs() {
  if (!_sqs) { const m = require('@aws-sdk/client-sqs'); _sqs = { m, client: new m.SQSClient({ region: AWS_REGION }) }; }
  return _sqs;
}
const { S3Client, PutObjectCommand } = require('@aws-sdk/client-s3');
const db = require('../config/db');
const { INFRA } = require('../config/plans');
const { log } = require('../utils/logger');

const AWS_REGION = INFRA.aws_region || 'us-east-1';
const SQS_QUEUE_URL = process.env.SQS_BUILD_QUEUE_URL || '';
const R2_BUCKET = INFRA.r2_bucket || 'genofx-storage';

const s3Client = new S3Client({
  region: 'auto',
  endpoint: INFRA.r2_endpoint,
  credentials: {
    accessKeyId: process.env.R2_ACCESS_KEY_ID || '',
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY || '',
  },
  forcePathStyle: true,
});

/**
 * Queue a build job to SQS.
 * The EC2 Spot worker will pick this up and execute it.
 *
 * @param {object} params
 * @param {string} params.buildId — UUID of the build record
 * @param {string} params.userId
 * @param {string} params.projectId
 * @param {string} params.gitUrl — repo to clone
 * @param {string} params.branch
 * @param {string} params.installCommand — e.g. "npm ci"
 * @param {string} params.buildCommand — e.g. "npm run build"
 * @param {string} params.outputDir — e.g. "dist"
 * @param {string} params.nodeVersion — e.g. "20"
 * @param {object} params.envVars — build environment variables
 * @param {string} params.githubToken — user's GitHub access token (for private repos)
 * @param {string} params.callbackUrl — where worker posts status updates
 * @param {boolean} params.resume — whether this is a resumed build after Spot interruption
 * @returns {{ messageId: string }}
 */
async function queueBuild({
  buildId, userId, projectId, gitUrl, branch, installCommand,
  buildCommand, outputDir, nodeVersion, envVars, githubToken, callbackUrl, resume = false,
}) {
  if (!SQS_QUEUE_URL) {
    throw new Error('SQS_BUILD_QUEUE_URL not configured. Build service unavailable.');
  }

  const message = {
    buildId,
    userId,
    projectId,
    gitUrl,
    branch: branch || 'main',
    installCommand: installCommand || 'npm ci',
    buildCommand: buildCommand || 'npm run build',
    outputDir: outputDir || 'dist',
    nodeVersion: nodeVersion || '20',
    envVars: envVars || {},
    githubToken: githubToken || null,
    callbackUrl: callbackUrl || `https://api.genofx.com/api/build/callback`,
    artifactPath: `builds/${userId}/${projectId}/${buildId}/`,
    r2Bucket: R2_BUCKET,
    resume,
    queuedAt: new Date().toISOString(),
  };

  const cmd = new (sqs().m.SendMessageCommand)({
    QueueUrl: SQS_QUEUE_URL,
    MessageBody: JSON.stringify(message),
    MessageGroupId: projectId, // FIFO: one build at a time per project
    MessageDeduplicationId: buildId,
  });

  const result = await sqs().client.send(cmd);
  log.info('[Build] Job queued to SQS', { buildId, projectId, messageId: result.MessageId });
  return { messageId: result.MessageId };
}

/**
 * Handle build status callback from EC2 Spot worker.
 * Worker posts status updates as it progresses through build stages.
 *
 * @param {object} payload — from worker POST
 * @param {string} payload.buildId
 * @param {string} payload.status — 'cloning'|'installing'|'building'|'uploading'|'success'|'failed'
 * @param {string} payload.logs — build log output (appended)
 * @param {number} payload.durationSeconds — total elapsed
 * @param {string} payload.error — error message if failed
 * @param {number} payload.artifactSizeBytes — final artifact size
 * @param {string} payload.secret — shared secret for auth
 */
async function handleBuildCallback(payload) {
  const { buildId, logs, durationSeconds, error, artifactSizeBytes, genofxConfig, logsReplace, commit } = payload;
  let { status } = payload;
  // The runner reports live phases; only success/failed/interrupted are terminal. Phases are kept in builds.phase.
  const PHASES = new Set(['cloning', 'installing', 'building', 'uploading']);

  if (!buildId) throw new Error('buildId required');

  const updates = [];
  const values = [buildId];
  let i = 2;

  if (status) {
    if (PHASES.has(status)) { updates.push(`phase=$${i++}`, `status='building'`); values.push(status); }
    else { updates.push(`status=$${i++}`, `phase=$${i++}`); values.push(status, status); }
  }
  // logsReplace: the runner sends the latest tail every time (bounded), so the stored log is always current, not duplicated
  if (logs) { updates.push(logsReplace ? `logs=$${i++}` : `logs=COALESCE(builds.logs,'')||$${i++}`); values.push(String(logs).slice(-60000)); }
  if (commit) { updates.push(`commit_sha=$${i++}`); values.push(String(commit).slice(0, 40)); }
  if (durationSeconds) { updates.push(`duration_seconds=$${i++}`); values.push(durationSeconds); }
  if (error) { updates.push(`error=$${i++}`); values.push(error); }
  if (artifactSizeBytes) { updates.push(`artifact_size_bytes=$${i++}`); values.push(artifactSizeBytes); }

  if (status === 'success' || status === 'failed') {
    updates.push(`completed_at=NOW()`);
  }

  if (updates.length === 0) return;

  await db.query(`UPDATE builds SET ${updates.join(',')} WHERE id=$1`, values);

  // If genofx.toml config was sent, apply it to the project
  if (genofxConfig && typeof genofxConfig === 'object') {
    const configParser = require('./configParser');
    const { valid, errors } = configParser.validateConfig(genofxConfig);
    if (valid) {
      const build = await db.query(`SELECT project_id, user_id FROM builds WHERE id=$1`, [buildId]);
      if (build.rows[0]?.project_id) {
        const merged = configParser.mergeConfig(genofxConfig, {});
        // Update project with toml-derived settings
        await db.query(
          `UPDATE build_projects SET build_command=COALESCE($2, build_command), install_command=COALESCE($3, install_command), output_dir=COALESCE($4, output_dir), node_version=COALESCE($5, node_version) WHERE id=$1`,
          [build.rows[0].project_id, merged.build.command, merged.build.install, merged.build.output, merged.build.node]
        );
      }
    }
  }

  // Update project status
  if (status === 'success' || status === 'failed') {
    const build = await db.query(`SELECT project_id, user_id, capacity, source, target_type FROM builds WHERE id=$1`, [buildId]);
    if (build.rows[0]) {
      // Pages site / Function build: put the artifact live (or record why not)
      if (build.rows[0].target_type) await require('./unifiedBuild').finalize(buildId, { status, error, durationSeconds, commit });
      else await db.query(
        `UPDATE build_projects SET status=$2, updated_at=NOW() WHERE id::text=$1`,
        [build.rows[0].project_id, status === 'success' ? 'idle' : 'error']
      ).catch(() => {});

      // Record + bill build minutes: first 100 min/month free, then \$0.01/min from credits.
      if (durationSeconds && build.rows[0].user_id) {
        const minutes = Math.ceil(durationSeconds / 60);
        try { await require('./creditService').meterAndCharge(build.rows[0].user_id, 'build_minutes', minutes, { service: build.rows[0].target_type === 'function' ? 'functions' : build.rows[0].target_type === 'site' ? 'pages' : 'build' }); } catch {}
      }

      // D1 analytics event for time-series charts in the CMS Builds page
      try {
        const ae = require('./analyticsEngine');
        ae.logBuild(
          build.rows[0].user_id,
          buildId,
          status,
          durationSeconds || 0,
          build.rows[0].capacity || 'spot',
          build.rows[0].source || 'github'
        );
      } catch {}
    }
  }

  // Also log interrupted builds (spot reclaim) — no minutes billed, still tracked
  if (status === 'interrupted') {
    try {
      const b = await db.query(`SELECT user_id, capacity, source FROM builds WHERE id=$1`, [buildId]);
      if (b.rows[0]) {
        const ae = require('./analyticsEngine');
        ae.logBuild(b.rows[0].user_id, buildId, 'interrupted', 0, b.rows[0].capacity || 'spot', b.rows[0].source || 'github');
      }
    } catch {}
  }

  log.info('[Build] Callback processed', { buildId, status });
}

/**
 * Get queue depth (for auto-scaling decisions and dashboard)
 */
async function getQueueDepth() {
  if (!SQS_QUEUE_URL) return 0;
  try {
    const cmd = new (sqs().m.GetQueueAttributesCommand)({
      QueueUrl: SQS_QUEUE_URL,
      AttributeNames: ['ApproximateNumberOfMessages', 'ApproximateNumberOfMessagesNotVisible'],
    });
    const result = await sqs().client.send(cmd);
    const pending = parseInt(result.Attributes?.ApproximateNumberOfMessages || '0');
    const inFlight = parseInt(result.Attributes?.ApproximateNumberOfMessagesNotVisible || '0');
    return { pending, inFlight, total: pending + inFlight };
  } catch {
    return { pending: 0, inFlight: 0, total: 0 };
  }
}

module.exports = {
  queueBuild,
  handleBuildCallback,
  getQueueDepth,
};
