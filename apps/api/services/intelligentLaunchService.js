const { ACCOUNT_ID } = require('../config/awsIdentity.js');
/**
 * Intelligent Instance Launcher — Hybrid Shared/Dedicated
 * 
 * Auto-switches between dedicated (per-user) and shared (multi-user) mode
 * based on real-time demand predictions.
 * 
 * LOW volume (< threshold): Dedicated per-user tasks (simple, no waste)
 * HIGH volume (>= threshold): Shared pool — multiple users on one larger Fargate task
 * 
 * Self-tuning: predictions refresh hourly from software_sessions data.
 */

const { ECSClient, RunTaskCommand, StopTaskCommand, RegisterTaskDefinitionCommand, DescribeTasksCommand } = require('@aws-sdk/client-ecs');
const { v4: uuidv4 } = require('uuid');
const db = require('../config/db');
const { log } = require('../utils/logger');

const AWS_REGION = process.env.ECS_REGION || 'us-east-1';
const ECS_CLUSTER = process.env.ECS_CLUSTER || 'genofx-cloud-os';
const ECS_SUBNETS = (process.env.ECS_SUBNETS || '').split(',').filter(Boolean);
const ECS_SECURITY_GROUPS = (process.env.ECS_SECURITY_GROUPS || '').split(',').filter(Boolean);

const ecsClient = new ECSClient({ region: AWS_REGION });

// ─── Config (DB-backed, cached 1 min) ────────────────────────────────────────

let _config = null;
let _configAt = 0;

async function getConfig() {
  if (_config && Date.now() - _configAt < 60_000) return _config;
  try {
    const r = await db.query(`SELECT value FROM system_config WHERE key = 'intelligent_launcher'`);
    _config = r.rows[0]?.value || defaultConfig();
  } catch { _config = defaultConfig(); }
  _configAt = Date.now();
  return _config;
}

function defaultConfig() {
  return {
    enabled: true,
    shared_threshold: 3,
    max_shared_instance_size_mb: 8192,
    idle_shared_timeout_min: 15,
    scale_up_at_percent: 80,
    prediction_lookback_days: 7,
    min_confidence_for_prewarming: 0.6,
  };
}

// ─── Prediction Engine ───────────────────────────────────────────────────────

/**
 * Predict demand for an app in the current hour.
 * Returns { predictedLaunches, confidence, shouldUseShared }
 */
async function predictDemand(appSlug) {
  const config = await getConfig();
  const now = new Date();
  const dow = now.getUTCDay();
  const hour = now.getUTCHours();

  try {
    // Check cached prediction (valid for 1 hour)
    const cached = await db.query(
      `SELECT predicted_launches, confidence FROM launch_predictions
       WHERE app_slug = $1 AND predicted_hour = $2 AND predicted_dow = $3
       AND last_calculated_at > NOW() - INTERVAL '1 hour'`,
      [appSlug, hour, dow]
    );
    if (cached.rows[0]) {
      const pl = parseFloat(cached.rows[0].predicted_launches);
      return { predictedLaunches: pl, confidence: parseFloat(cached.rows[0].confidence), shouldUseShared: pl >= config.shared_threshold };
    }

    // Fresh calculation: weighted moving average
    const rows = await db.query(
      `SELECT EXTRACT(DOW FROM started_at)::int as d, EXTRACT(HOUR FROM started_at)::int as h, COUNT(*)::int as c
       FROM software_sessions
       WHERE software_slug = $1 AND started_at > NOW() - INTERVAL '${config.prediction_lookback_days} days'
         AND status IN ('running','stopped')
       GROUP BY d, h`, [appSlug]
    );

    if (rows.rows.length === 0) return { predictedLaunches: 0, confidence: 0, shouldUseShared: false };

    let wSum = 0, wTotal = 0;
    for (const r of rows.rows) {
      let w = 1;
      if (r.d === dow) w *= 3;
      if (r.h === hour) w *= 2;
      else if (Math.abs(r.h - hour) === 1) w *= 1.5;
      wSum += r.c * w;
      wTotal += w;
    }
    const predicted = wTotal > 0 ? wSum / wTotal : 0;
    const confidence = Math.min(1, rows.rows.length / (config.prediction_lookback_days * 2));

    // Cache
    await db.query(
      `INSERT INTO launch_predictions (app_slug, predicted_hour, predicted_dow, predicted_launches, confidence, last_calculated_at)
       VALUES ($1,$2,$3,$4,$5,NOW()) ON CONFLICT (app_slug, predicted_hour, predicted_dow)
       DO UPDATE SET predicted_launches=$4, confidence=$5, last_calculated_at=NOW()`,
      [appSlug, hour, dow, predicted.toFixed(2), confidence.toFixed(3)]
    );

    return { predictedLaunches: Math.round(predicted * 10) / 10, confidence, shouldUseShared: predicted >= config.shared_threshold };
  } catch (err) {
    log.warn('[IntelligentLaunch] Prediction error, defaulting to dedicated', { appSlug, error: err.message });
    return { predictedLaunches: 0, confidence: 0, shouldUseShared: false };
  }
}

// ─── Shared Pool ─────────────────────────────────────────────────────────────

/**
 * Find a running shared instance with available capacity.
 */
async function findAvailableShared(appSlug, requestedMemMb) {
  const r = await db.query(
    `SELECT *, (memory_mb - allocated_users * memory_per_user_mb) as free_mem
     FROM shared_instances
     WHERE app_slug = $1 AND status = 'running'
       AND allocated_users < max_users
       AND (memory_mb - allocated_users * memory_per_user_mb) >= $2
     ORDER BY allocated_users DESC LIMIT 1`,
    [appSlug, requestedMemMb]
  );
  return r.rows[0] || null;
}

/**
 * Allocate user to shared instance (atomic).
 */
async function allocateUser(instanceId, userId, sessionId, memMb) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const upd = await client.query(
      `UPDATE shared_instances SET allocated_users = allocated_users + 1, last_activity_at = NOW()
       WHERE id = $1 AND allocated_users < max_users RETURNING *`,
      [instanceId]
    );
    if (!upd.rows[0]) { await client.query('ROLLBACK'); return null; }
    await client.query(
      `INSERT INTO shared_instance_users (shared_instance_id, user_id, session_id, allocated_memory_mb)
       VALUES ($1,$2,$3,$4) ON CONFLICT (shared_instance_id, user_id)
       DO UPDATE SET session_id=$3, left_at=NULL, joined_at=NOW()`,
      [instanceId, userId, sessionId, memMb]
    );
    await client.query('COMMIT');
    return upd.rows[0];
  } catch (e) { await client.query('ROLLBACK'); throw e; }
  finally { client.release(); }
}

/**
 * Deallocate user from shared instance (on stop).
 */
async function deallocateUser(instanceId, userId) {
  try {
    await db.query(`UPDATE shared_instance_users SET left_at=NOW() WHERE shared_instance_id=$1 AND user_id=$2 AND left_at IS NULL`, [instanceId, userId]);
    await db.query(`UPDATE shared_instances SET allocated_users=GREATEST(0,allocated_users-1), last_activity_at=NOW() WHERE id=$1`, [instanceId]);
  } catch (e) { log.warn('[IntelligentLaunch] Dealloc failed', { instanceId, userId, error: e.message }); }
}

/**
 * Launch a new shared instance sized for predicted demand.
 */
async function launchSharedInstance(appSlug, predictedUsers) {
  const config = await getConfig();
  const appR = await db.query(`SELECT memory_per_user_mb, port, docker_image FROM genofx_apps WHERE slug=$1`, [appSlug]);
  const app = appR.rows[0];
  if (!app) throw new Error(`App ${appSlug} not found in catalog`);

  const memPerUser = app.memory_per_user_mb || 1024;
  const targetUsers = Math.min(Math.max(Math.ceil(predictedUsers), 2), 8);
  const totalMem = Math.min(targetUsers * memPerUser, config.max_shared_instance_size_mb);
  const { cpu, memory } = pickFargateTier(totalMem);
  const maxUsers = Math.floor(memory / memPerUser);
  const instanceId = uuidv4();

  await db.query(
    `INSERT INTO shared_instances (id, app_slug, status, cpu_units, memory_mb, memory_per_user_mb, max_users, container_port)
     VALUES ($1,$2,'launching',$3,$4,$5,$6,$7)`,
    [instanceId, appSlug, cpu, memory, memPerUser, maxUsers, app.port || 80]
  );

  try {
    const taskArn = await runSharedTask({ instanceId, appSlug, imageUri: app.docker_image, port: app.port || 80, cpu, memory });
    await db.query(`UPDATE shared_instances SET task_arn=$2 WHERE id=$1`, [instanceId, taskArn]);
    log.info('[IntelligentLaunch] Shared instance launched', { instanceId, appSlug, cpu, memory, maxUsers });
    return { instanceId, taskArn, maxUsers, memory, publicIp: null };
  } catch (e) {
    await db.query(`UPDATE shared_instances SET status='stopped' WHERE id=$1`, [instanceId]);
    throw e;
  }
}

function pickFargateTier(requiredMb) {
  const tiers = [
    { cpu: 256, memory: 512 },
    { cpu: 512, memory: 1024 },
    { cpu: 1024, memory: 2048 },
    { cpu: 2048, memory: 4096 },
    { cpu: 4096, memory: 8192 },
  ];
  return tiers.find(t => t.memory >= requiredMb) || tiers[tiers.length - 1];
}

async function runSharedTask({ instanceId, appSlug, imageUri, port, cpu, memory }) {
  if (!process.env.AWS_ACCESS_KEY_ID) {
    const stub = `arn:aws:ecs:us-east-1:000000000000:task/${ECS_CLUSTER}/stub-shared-${instanceId}`;
    log.info('[IntelligentLaunch] STUB MODE', { instanceId });
    return stub;
  }

  const family = `genofx-shared-${appSlug}`.replace(/[^a-zA-Z0-9-]/g, '-').slice(0, 255);
  const reg = await ecsClient.send(new RegisterTaskDefinitionCommand({
    family,
    networkMode: 'awsvpc',
    requiresCompatibilities: ['FARGATE'],
    cpu: String(cpu),
    memory: String(memory),
    executionRoleArn: process.env.ECS_EXECUTION_ROLE_ARN || `arn:aws:iam::${ACCOUNT_ID}:role/ecsTaskExecutionRole`,
    taskRoleArn: process.env.ECS_TASK_ROLE_ARN || `arn:aws:iam::${ACCOUNT_ID}:role/ecsTaskExecutionRole`,
    containerDefinitions: [{
      name: 'app',
      image: imageUri,
      portMappings: [{ containerPort: port, hostPort: port, protocol: 'tcp' }],
      essential: true,
      environment: [
        { name: 'GENOFX_SHARED_INSTANCE_ID', value: instanceId },
        { name: 'GENOFX_APP_SLUG', value: appSlug },
        { name: 'GENOFX_MODE', value: 'shared' },
        { name: 'AWS_DEFAULT_REGION', value: 'auto' },
        { name: 'AWS_ACCESS_KEY_ID', value: process.env.R2_ACCESS_KEY_ID || '' },
        { name: 'AWS_SECRET_ACCESS_KEY', value: process.env.R2_SECRET_ACCESS_KEY || '' },
        { name: 'AWS_ENDPOINT_URL_S3', value: process.env.R2_ENDPOINT || '' },
      ],
      logConfiguration: {
        logDriver: 'awslogs',
        options: { 'awslogs-group': '/ecs/genofx-apps', 'awslogs-region': AWS_REGION, 'awslogs-stream-prefix': `shared-${appSlug}`, 'awslogs-create-group': 'true' },
      },
      stopTimeout: 120,
    }],
  }));

  const run = await ecsClient.send(new RunTaskCommand({
    cluster: ECS_CLUSTER,
    taskDefinition: reg.taskDefinition.taskDefinitionArn,
    count: 1,
    networkConfiguration: { awsvpcConfiguration: { subnets: ECS_SUBNETS, securityGroups: ECS_SECURITY_GROUPS, assignPublicIp: 'ENABLED' } },
    capacityProviderStrategy: [
      { capacityProvider: 'FARGATE_SPOT', weight: 4, base: 0 },
      { capacityProvider: 'FARGATE', weight: 1, base: 1 },
    ],
    tags: [{ key: 'genofx:shared-instance', value: instanceId }, { key: 'genofx:app', value: appSlug }],
  }));

  if (!run.tasks?.[0] || run.failures?.length) throw new Error(run.failures?.[0]?.reason || 'ECS launch failed');
  return run.tasks[0].taskArn;
}

// ─── Main Entry Point: Intelligent Launch ────────────────────────────────────

/**
 * Intelligently launch an app for a user.
 * Decides shared vs dedicated based on current demand prediction.
 * 
 * @param {object} params - Same as softwareLaunchService.launchSoftware
 * @returns {object} { sessionId, streamUrl, taskArn, mode: 'shared'|'dedicated', sharedInstanceId? }
 */
async function intelligentLaunch({ userId, workspaceId, softwareSlug, tier, cpu, memory }) {
  const config = await getConfig();
  if (!config.enabled) {
    // Intelligent launcher disabled — fall through to dedicated
    return { mode: 'dedicated', sharedInstanceId: null };
  }

  const requestedMemory = memory || 1024;

  // High resource requests always get dedicated (can't efficiently share 4GB+ users)
  if (requestedMemory > 2048) {
    log.info('[IntelligentLaunch] High resource request → dedicated', { userId, softwareSlug, requestedMemory });
    return { mode: 'dedicated', sharedInstanceId: null };
  }

  // Check if app supports sharing
  const appR = await db.query(`SELECT shareable, memory_per_user_mb FROM genofx_apps WHERE slug=$1`, [softwareSlug]);
  const app = appR.rows[0];
  if (!app || app.shareable === false) {
    return { mode: 'dedicated', sharedInstanceId: null };
  }

  // Get demand prediction
  const prediction = await predictDemand(softwareSlug);

  if (!prediction.shouldUseShared) {
    // Low demand → dedicated (Phase 1 behavior)
    log.info('[IntelligentLaunch] Low demand → dedicated', { userId, softwareSlug, predicted: prediction.predictedLaunches });
    return { mode: 'dedicated', sharedInstanceId: null };
  }

  // High demand → try shared pool
  log.info('[IntelligentLaunch] High demand → trying shared', { userId, softwareSlug, predicted: prediction.predictedLaunches });

  // Look for existing shared instance with capacity
  let shared = await findAvailableShared(softwareSlug, requestedMemory);

  // If none available, launch a new shared instance
  if (!shared) {
    try {
      const launched = await launchSharedInstance(softwareSlug, prediction.predictedLaunches);
      // Wait briefly for instance to start (it's async, will be 'launching' state)
      // The user will get assigned but may need to wait for the task to reach RUNNING
      shared = await db.query(`SELECT * FROM shared_instances WHERE id=$1`, [launched.instanceId]);
      shared = shared.rows[0];
    } catch (err) {
      log.warn('[IntelligentLaunch] Shared launch failed, falling back to dedicated', { error: err.message });
      return { mode: 'dedicated', sharedInstanceId: null };
    }
  }

  if (!shared) {
    return { mode: 'dedicated', sharedInstanceId: null };
  }

  return { mode: 'shared', sharedInstanceId: shared.id, sharedInstance: shared };
}

// ─── Pool Health & Cleanup ───────────────────────────────────────────────────

/**
 * Stop idle shared instances (no users for idle_shared_timeout_min).
 * Called by cron every 5 minutes.
 */
async function cleanupIdleShared() {
  const config = await getConfig();
  const timeout = config.idle_shared_timeout_min || 15;

  try {
    const idle = await db.query(
      `SELECT id, task_arn, app_slug FROM shared_instances
       WHERE status = 'running' AND allocated_users = 0
         AND last_activity_at < NOW() - INTERVAL '${timeout} minutes'`
    );

    for (const inst of idle.rows) {
      try {
        if (inst.task_arn && !inst.task_arn.includes('stub-')) {
          await ecsClient.send(new StopTaskCommand({ cluster: ECS_CLUSTER, task: inst.task_arn, reason: 'Idle shared instance cleanup' }));
        }
        await db.query(`UPDATE shared_instances SET status='stopped', stopped_at=NOW() WHERE id=$1`, [inst.id]);
        log.info('[IntelligentLaunch] Stopped idle shared instance', { id: inst.id, appSlug: inst.app_slug });
      } catch (e) { log.warn('[IntelligentLaunch] Failed to stop shared', { id: inst.id, error: e.message }); }
    }
    return idle.rows.length;
  } catch (e) {
    log.error('[IntelligentLaunch] Idle cleanup error', { error: e.message });
    return 0;
  }
}

/**
 * Check health of shared instances — mark crashed ones as stopped.
 * Resolves public IPs for instances in 'launching' state.
 */
async function healthCheckShared() {
  try {
    // Check launching instances (resolve IP when task reaches RUNNING)
    const launching = await db.query(
      `SELECT id, task_arn FROM shared_instances WHERE status='launching' AND task_arn IS NOT NULL AND created_at > NOW() - INTERVAL '10 minutes'`
    );

    for (const inst of launching.rows) {
      if (!inst.task_arn || inst.task_arn.includes('stub-')) continue;
      try {
        const desc = await ecsClient.send(new DescribeTasksCommand({ cluster: ECS_CLUSTER, tasks: [inst.task_arn] }));
        const task = desc.tasks?.[0];
        if (!task) continue;

        if (task.lastStatus === 'RUNNING') {
          const eni = task.attachments?.find(a => a.type === 'ElasticNetworkInterface');
          const ipDetail = eni?.details?.find(d => d.name === 'publicIPv4Address');
          const publicIp = ipDetail?.value || null;
          await db.query(`UPDATE shared_instances SET status='running', public_ip=$2 WHERE id=$1`, [inst.id, publicIp]);
          log.info('[IntelligentLaunch] Shared instance now running', { id: inst.id, publicIp });
        } else if (task.lastStatus === 'STOPPED') {
          await db.query(`UPDATE shared_instances SET status='stopped', stopped_at=NOW() WHERE id=$1`, [inst.id]);
        }
      } catch (e) { /* ignore describe errors */ }
    }

    // Check running instances — verify they're still alive
    const running = await db.query(
      `SELECT id, task_arn FROM shared_instances WHERE status='running' AND task_arn IS NOT NULL`
    );
    for (const inst of running.rows) {
      if (!inst.task_arn || inst.task_arn.includes('stub-')) continue;
      try {
        const desc = await ecsClient.send(new DescribeTasksCommand({ cluster: ECS_CLUSTER, tasks: [inst.task_arn] }));
        const task = desc.tasks?.[0];
        if (task && task.lastStatus === 'STOPPED') {
          await db.query(`UPDATE shared_instances SET status='stopped', stopped_at=NOW() WHERE id=$1`, [inst.id]);
          // Deallocate all users
          await db.query(`UPDATE shared_instance_users SET left_at=NOW() WHERE shared_instance_id=$1 AND left_at IS NULL`, [inst.id]);
          log.warn('[IntelligentLaunch] Shared instance died, users deallocated', { id: inst.id });
        }
      } catch (e) { /* ignore */ }
    }
  } catch (e) {
    log.error('[IntelligentLaunch] Health check error', { error: e.message });
  }
}

/**
 * Refresh all predictions for active apps. Called hourly.
 */
async function refreshPredictions() {
  try {
    const apps = await db.query(
      `SELECT DISTINCT software_slug FROM software_sessions
       WHERE started_at > NOW() - INTERVAL '7 days' AND status IN ('running','stopped')`
    );
    for (const row of apps.rows) {
      await predictDemand(row.software_slug);
    }
    log.info('[IntelligentLaunch] Predictions refreshed', { apps: apps.rows.length });
  } catch (e) {
    log.error('[IntelligentLaunch] Prediction refresh error', { error: e.message });
  }
}

/**
 * Scale-up check: if any running shared instance is at 80%+ capacity, pre-launch another.
 */
async function scaleCheck() {
  const config = await getConfig();
  try {
    const hot = await db.query(
      `SELECT app_slug, max_users, allocated_users FROM shared_instances
       WHERE status = 'running' AND (allocated_users::float / NULLIF(max_users,0)) >= ($1 / 100.0)`,
      [config.scale_up_at_percent]
    );
    for (const inst of hot.rows) {
      // Check if another instance already exists (launching or running with capacity)
      const existing = await db.query(
        `SELECT id FROM shared_instances WHERE app_slug=$1 AND status IN ('launching','running') AND allocated_users < max_users`,
        [inst.app_slug]
      );
      if (existing.rows.length === 0) {
        log.info('[IntelligentLaunch] Scale-up triggered', { appSlug: inst.app_slug, usage: `${inst.allocated_users}/${inst.max_users}` });
        await launchSharedInstance(inst.app_slug, inst.max_users).catch(e => log.warn('[IntelligentLaunch] Scale-up failed', { error: e.message }));
      }
    }
  } catch (e) {
    log.error('[IntelligentLaunch] Scale check error', { error: e.message });
  }
}

module.exports = {
  intelligentLaunch,
  predictDemand,
  allocateUser,
  deallocateUser,
  findAvailableShared,
  launchSharedInstance,
  cleanupIdleShared,
  healthCheckShared,
  refreshPredictions,
  scaleCheck,
  getConfig,
};
