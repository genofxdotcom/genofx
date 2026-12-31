const { ACCOUNT_ID } = require('../config/awsIdentity.js');
/**
 * Software Launch Service — GenofX Cloud OS v4
 *
 * Handles per-software ECS Fargate task launch.
 * Uses KasmWeb Docker images from Docker Hub (port 6901, KasmVNC streaming).
 * Each software runs as a separate Fargate task with KasmVNC for browser streaming.
 *
 * Flow:
 *   1. User clicks Launch on dashboard
 *   2. Backend validates plan limits (concurrent sessions)
 *   3. Backend queries genofx_apps for docker_image
 *   4. Backend runs ECS Fargate task with that image
 *   5. Task starts → KasmVNC server exposes port 6901
 *   6. Backend returns the HTTPS URL for the frontend to iframe
 *   7. Frontend renders the stream via iframe to :6901
 *   8. On session end → sync files to S3 → stop task
 */

const { ECSClient, RunTaskCommand, StopTaskCommand, DescribeTasksCommand, RegisterTaskDefinitionCommand } = require('@aws-sdk/client-ecs');
const { v4: uuidv4 } = require('uuid');
const db = require('../config/db');
const { log } = require('../utils/logger');

// Configuration
const AWS_REGION = process.env.ECS_REGION || 'us-east-1';
const ECS_CLUSTER = process.env.ECS_CLUSTER || 'genofx-cloud-os';
const ECR_BASE = process.env.ECR_BASE || `${ACCOUNT_ID}.dkr.ecr.us-east-1.amazonaws.com/genofx-cloud-os`;
const ECS_SUBNETS = (process.env.ECS_SUBNETS || '').split(',').filter(Boolean);
const ECS_SECURITY_GROUPS = (process.env.ECS_SECURITY_GROUPS || '').split(',').filter(Boolean);
const S3_USERDATA_BUCKET = process.env.S3_USERDATA_BUCKET || 'genofx-userdata';

// Plan limits (locked: Free=1, Enterprise=1 concurrent session)
const SESSION_LIMITS = {
  free: 1,
  enterprise: 1,
};

const ecsClient = new ECSClient({ region: AWS_REGION });

/**
 * Launch a software session for a user.
 * @param {object} params
 * @param {string} params.userId - User ID
 * @param {string} params.workspaceId - Workspace ID
 * @param {string} params.softwareSlug - e.g. "vscode", "terminal", "blender"
 * @param {string} params.tier - "free" or "enterprise"
 * @returns {object} { sessionId, streamUrl, taskArn }
 */
async function launchSoftware({ userId, workspaceId, softwareSlug, tier = 'free', cpu, memory }) {
  if (!userId || !softwareSlug) {
    throw new Error('userId and softwareSlug are required');
  }

  const maxConcurrent = SESSION_LIMITS[tier] || SESSION_LIMITS.free;

  // 1. Check concurrent session limit (count both launching and running sessions)
  const activeSessions = await db.query(
    `SELECT COUNT(*) as cnt FROM software_sessions
     WHERE user_id = $1 AND status IN ('launching', 'running')`,
    [userId]
  );
  const activeCount = parseInt(activeSessions.rows[0]?.cnt || '0', 10);

  if (activeCount >= maxConcurrent) {
    // Send session limit warning email (non-blocking)
    try {
      const emailService = require('./emailServiceFactory');
      const userResult = await db.query(`SELECT email, username FROM users WHERE id = $1`, [userId]);
      const userEmail = userResult.rows[0]?.email;
      const userName = userResult.rows[0]?.username || 'User';
      if (userEmail) {
        emailService.sendSessionLimitWarning(userEmail, {
          userName,
          activeCount,
          maxSessions: maxConcurrent,
          tier: tier || 'free'
        }).catch(err => log.warn('[SoftwareLaunch] Failed to send session limit email:', err.message));
      }
    } catch (emailErr) {
      log.warn('[SoftwareLaunch] Email service unavailable:', emailErr.message);
    }

    const error = new Error(
      `You can only run ${maxConcurrent} application${maxConcurrent > 1 ? 's' : ''} simultaneously. You have ${activeCount} active session${activeCount > 1 ? 's' : ''}. Close a running session to launch a new one.`
    );
    error.statusCode = 429;
    error.limit = maxConcurrent;
    error.active = activeCount;
    throw error;
  }

  // Resource tier validation
  const { VALID_FARGATE_COMBOS, PLAN_MAX_MEMORY } = require('../config/plans');
  const requestedCpu = cpu ? parseInt(cpu, 10) : 512;
  const requestedMemory = memory ? parseInt(memory, 10) : 1024;

  // Validate it's a valid Fargate combination
  const validMemoryForCpu = VALID_FARGATE_COMBOS[requestedCpu];
  if (!validMemoryForCpu || !validMemoryForCpu.includes(requestedMemory)) {
    const error = new Error(`Invalid resource configuration: ${requestedCpu} CPU / ${requestedMemory}MB memory. Valid combinations: 256/512, 512/1024, 1024/2048, 2048/4096, 4096/8192`);
    error.statusCode = 400;
    throw error;
  }

  // Validate against plan limits
  const maxMemory = PLAN_MAX_MEMORY[tier] || PLAN_MAX_MEMORY.free;
  if (requestedMemory > maxMemory) {
    const error = new Error(`Your ${tier} plan allows a maximum of ${maxMemory}MB memory. Upgrade to Enterprise for up to 8192MB.`);
    error.statusCode = 400;
    throw error;
  }

  // 2. Check daily/monthly compute usage
  // (simplified — in production, track per-minute via cron)

  // 3. Resolve Docker image from genofx_apps
  const catalogResult = await db.query(
    `SELECT docker_image, port FROM genofx_apps WHERE slug = $1`,
    [softwareSlug]
  );
  let catalogEntry = catalogResult.rows[0];
  if (!catalogEntry) {
    throw new Error(`App "${softwareSlug}" not found in catalog`);
  }
  const imageUri = catalogEntry?.docker_image || `${ECR_BASE}:${softwareSlug}`;
  const containerPort = catalogEntry?.port || 6901;

  // 3b. Load user's custom env vars for this app
  let userEnvVars = [];
  try {
    const configResult = await db.query(
      `SELECT env_vars FROM user_app_config WHERE user_id = $1 AND app_slug = $2`,
      [userId, softwareSlug]
    );
    if (configResult.rows[0]?.env_vars) {
      const envObj = configResult.rows[0].env_vars;
      userEnvVars = Object.entries(envObj).map(([name, value]) => ({ name, value: String(value) }));
    }
  } catch {}

  // 4. Create session record
  const sessionId = uuidv4();
  await db.query(
    `INSERT INTO software_sessions (id, user_id, workspace_id, software_slug, status, image_uri, cpu_units, memory_mb, created_at)
     VALUES ($1, $2, $3, $4, 'launching', $5, $6, $7, NOW())`,
    [sessionId, userId, workspaceId, softwareSlug, imageUri, requestedCpu, requestedMemory]
  );

  // 5. Run ECS Fargate task
  try {
    const taskArn = await runFargateTask({
      sessionId,
      userId,
      workspaceId,
      softwareSlug,
      imageUri,
      userEnvVars,
      requestedCpu,
      requestedMemory,
    });

    // 6. Update session with task ARN — keep status as 'launching' until task is confirmed RUNNING
    // The frontend polls getActiveSessions which will resolve the stream URL and update status
    await db.query(
      `UPDATE software_sessions SET task_arn = $2, started_at = NOW()
       WHERE id = $1`,
      [sessionId, taskArn]
    );

    // 7. Don't try to get stream URL here — task is still PROVISIONING
    // Frontend will poll /api/software/sessions which calls getActiveSessions
    // That function will resolve stream URL once task reaches RUNNING state

    log.info('[SoftwareLaunch] Task submitted, waiting for RUNNING state', { sessionId, userId, softwareSlug, taskArn });

    return { sessionId, streamUrl: null, taskArn };
  } catch (error) {
    // Mark session as failed
    await db.query(
      `UPDATE software_sessions SET status = 'failed', error = $2 WHERE id = $1`,
      [sessionId, error.message]
    );
    log.error('[SoftwareLaunch] Failed to launch', { sessionId, userId, softwareSlug, error: error.message });
    throw error;
  }
}

/**
 * Check if AWS credentials are available for ECS operations.
 * @returns {boolean}
 */
function hasAwsCredentials() {
  return !!(process.env.AWS_ACCESS_KEY_ID);
}

/**
 * Run an ECS Fargate task for the software.
 * When AWS credentials are unavailable, returns a stub task ARN for local development.
 */
async function runFargateTask({ sessionId, userId, workspaceId, softwareSlug, imageUri, userEnvVars = [], requestedCpu = 512, requestedMemory = 1024 }) {
  // Stub mode: skip real ECS call when AWS credentials are unavailable
  if (!hasAwsCredentials()) {
    const stubTaskId = `stub-${sessionId}`;
    const stubTaskArn = `arn:aws:ecs:us-east-1:000000000000:task/${ECS_CLUSTER}/${stubTaskId}`;
    log.info('[SoftwareLaunch] STUB MODE — skipping ECS RunTaskCommand', { sessionId, softwareSlug, stubTaskArn });
    return stubTaskArn;
  }

  // ECS doesn't allow overriding container image in RunTask.
  // We must register a new task definition revision with the correct image.
  const { RegisterTaskDefinitionCommand } = require('@aws-sdk/client-ecs');

  // Get the container port from the image config
  const portResult = await db.query(
    `SELECT port FROM genofx_apps WHERE slug = $1
     UNION SELECT port FROM genofx_apps WHERE slug = $1
     LIMIT 1`,
    [softwareSlug]
  );
  const containerPort = portResult.rows[0]?.port || 80; // Default to port 80 for web apps

  // Register a task definition with the correct image — v3 (no EFS mount, apps use S3 for persistence)
  const taskDefName = `genofx-v2-${softwareSlug}`.replace(/[^a-zA-Z0-9-]/g, '-').slice(0, 255);
  console.log('[LAUNCH-DEBUG] Registering task def:', taskDefName, 'image:', imageUri, 'port:', containerPort, 'cpu:', requestedCpu, 'mem:', requestedMemory);
  const registerResult = await ecsClient.send(new RegisterTaskDefinitionCommand({
    family: taskDefName,
    networkMode: 'awsvpc',
    requiresCompatibilities: ['FARGATE'],
    cpu: String(requestedCpu),
    memory: String(requestedMemory),
    executionRoleArn: process.env.ECS_EXECUTION_ROLE_ARN || `arn:aws:iam::<account>:role/ecsTaskExecutionRole`,
    taskRoleArn: process.env.ECS_TASK_ROLE_ARN || `arn:aws:iam::<account>:role/ecsTaskExecutionRole`,
    volumes: [],
    containerDefinitions: [{
      name: 'app',
      image: imageUri,
      portMappings: [{ containerPort, hostPort: containerPort, protocol: 'tcp' }],
      essential: true,
      mountPoints: [],
      environment: [
        { name: 'GENOFX_SESSION_ID', value: sessionId },
        { name: 'GENOFX_USER_ID', value: String(userId) },
        { name: 'GENOFX_WORKSPACE_ID', value: String(workspaceId) },
        { name: 'GENOFX_APP_SLUG', value: softwareSlug },
        { name: 'GENOFX_API_BASE', value: process.env.API_BASE || 'https://api.genofx.com' },
        { name: 'GENOFX_S3_BUCKET', value: process.env.R2_BUCKET || S3_USERDATA_BUCKET },
        { name: 'GENOFX_S3_PREFIX', value: `users/${userId}/apps/${softwareSlug}` },
        { name: 'GENOFX_DATA_DIR', value: '/data' },
        { name: 'GENOFX_SYNC_ENABLED', value: 'true' },
        { name: 'AWS_DEFAULT_REGION', value: 'auto' },
        { name: 'AWS_ACCESS_KEY_ID', value: process.env.R2_ACCESS_KEY_ID || '' },
        { name: 'AWS_SECRET_ACCESS_KEY', value: process.env.R2_SECRET_ACCESS_KEY || '' },
        { name: 'AWS_ENDPOINT_URL_S3', value: process.env.R2_ENDPOINT || '' },
        ...userEnvVars,
      ],
      logConfiguration: {
        logDriver: 'awslogs',
        options: {
          'awslogs-group': `/ecs/genofx-apps`,
          'awslogs-region': AWS_REGION,
          'awslogs-stream-prefix': softwareSlug,
          'awslogs-create-group': 'true',
        },
      },
      stopTimeout: 120,
    }],
  }));

  const taskDefinitionArn = registerResult.taskDefinition.taskDefinitionArn;
  log.info('[SoftwareLaunch] Registered task def', { taskDefName, image: imageUri, port: containerPort, taskDefinitionArn });

  // Run the task with the registered definition
  const command = new RunTaskCommand({
    cluster: ECS_CLUSTER,
    taskDefinition: taskDefinitionArn,
    count: 1,
    networkConfiguration: {
      awsvpcConfiguration: {
        subnets: ECS_SUBNETS.length > 0 ? ECS_SUBNETS : undefined,
        securityGroups: ECS_SECURITY_GROUPS.length > 0 ? ECS_SECURITY_GROUPS : undefined,
        assignPublicIp: 'ENABLED',
      },
    },
    capacityProviderStrategy: [
      { capacityProvider: 'FARGATE_SPOT', weight: 4, base: 0 },
      { capacityProvider: 'FARGATE', weight: 1, base: 1 },
    ],
    tags: [
      { key: 'genofx:session', value: sessionId },
      { key: 'genofx:user', value: String(userId) },
      { key: 'genofx:software', value: softwareSlug },
    ],
  });

  const result = await ecsClient.send(command);
  const task = result.tasks?.[0];

  if (!task || result.failures?.length > 0) {
    const failReason = result.failures?.[0]?.reason || 'Unknown ECS failure';
    throw new Error(`ECS task launch failed: ${failReason}`);
  }

  return task.taskArn;
}

/**
 * Get the stream URL for a running task (public IP + port for KasmVNC/webapp).
 * Queries ECS DescribeTasks → gets ENI → queries EC2 for public IP.
 * For stub tasks (local dev), returns a mock stream URL.
 */
async function getTaskStreamUrl(taskArn, port = 6901, isWebapp = false, sessionId = null) {
  if (!taskArn) {
    return null;
  }

  // Stub mode: return mock stream URL for local development
  if (taskArn.includes('stub-')) {
    const mockIp = '127.0.0.1';
    const protocol = isWebapp ? 'http' : 'https';
    const stubStreamUrl = `${protocol}://${mockIp}:${port}`;
    log.info('[getTaskStreamUrl] STUB MODE — returning mock stream URL', { taskArn, stubStreamUrl });
    return stubStreamUrl;
  }

  try {
    const { DescribeTasksCommand } = require('@aws-sdk/client-ecs');
    const result = await ecsClient.send(new DescribeTasksCommand({
      cluster: ECS_CLUSTER,
      tasks: [taskArn],
    }));

    const task = result.tasks?.[0];
    if (!task) {
      log.info('[getTaskStreamUrl] Task not found or MISSING', { taskArn });
      return null;
    }
    if (task.lastStatus !== 'RUNNING') {
      log.info('[getTaskStreamUrl] Task not RUNNING yet', { taskArn, status: task.lastStatus });
      return null;
    }

    // Get ENI ID from attachments
    const eniAttachment = task.attachments?.find(a => a.type === 'ElasticNetworkInterface');
    const eniId = eniAttachment?.details?.find(d => d.name === 'networkInterfaceId')?.value;

    if (!eniId) {
      log.warn('[getTaskStreamUrl] No ENI found in task attachments', { taskArn, attachments: JSON.stringify(task.attachments) });
      return null;
    }

    // Query EC2 for the public IP of this ENI
    const { EC2Client, DescribeNetworkInterfacesCommand } = require('@aws-sdk/client-ec2');
    const ec2 = new EC2Client({ region: AWS_REGION });
    const eniResult = await ec2.send(new DescribeNetworkInterfacesCommand({
      NetworkInterfaceIds: [eniId],
    }));

    const publicIp = eniResult.NetworkInterfaces?.[0]?.Association?.PublicIp;
    if (publicIp) {
      // Both webapps and software go through our HTTPS proxy to avoid mixed content
      // The proxy authenticates via the session token (no auth header needed for iframes)
      const directUrl = `http://${publicIp}:${port}`;
      // For KasmVNC (software): direct HTTPS (KasmVNC has its own SSL)
      // For webapps: proxy through our HTTPS API with session token auth
      const streamUrl = isWebapp
        ? `${process.env.API_BASE || 'https://api.genofx.com'}/api/stream/proxy?target=${encodeURIComponent(directUrl)}&token=${sessionId || ''}`
        : `https://${publicIp}:${port}`;
      log.info('[getTaskStreamUrl] Resolved stream URL', { taskArn, publicIp, port, isWebapp, url: streamUrl });
      return streamUrl;
    }

    log.warn('[getTaskStreamUrl] ENI has no public IP', { taskArn, eniId, eni: JSON.stringify(eniResult.NetworkInterfaces?.[0]?.Association) });
    return null;
  } catch (err) {
    log.error('[getTaskStreamUrl] Error resolving stream URL', { taskArn, error: err.message, code: err.name, stack: err.stack });
    console.error('[STREAM_URL_NULL] Failed to resolve stream URL for task:', taskArn, 'Error:', err.message);
    return null;
  }
}

/**
 * Stop a running software session.
 * For stub tasks (local dev), skips the ECS StopTaskCommand and just updates DB.
 */
async function stopSession(sessionId, userId) {
  const session = await db.query(
    `SELECT * FROM software_sessions WHERE id = $1 AND user_id = $2 AND status IN ('launching', 'running')`,
    [sessionId, userId]
  );

  if (!session.rows[0]) {
    throw new Error('Session not found or already stopped');
  }

  const { task_arn } = session.rows[0];

  // Stop ECS task — skip for stub tasks (local dev without AWS credentials)
  if (task_arn && !task_arn.includes('stub-')) {
    try {
      await ecsClient.send(new StopTaskCommand({
        cluster: ECS_CLUSTER,
        task: task_arn,
        reason: 'User requested stop',
      }));
    } catch (error) {
      log.warn('[SoftwareLaunch] Failed to stop ECS task', { sessionId, taskArn: task_arn, error: error.message });
    }
  } else if (task_arn && task_arn.includes('stub-')) {
    log.info('[SoftwareLaunch] STUB MODE — skipping ECS StopTaskCommand', { sessionId, taskArn: task_arn });
  }

  // Update session status in DB (works for both real and stub tasks)
  await db.query(
    `UPDATE software_sessions SET status = 'stopped', stopped_at = NOW() WHERE id = $1`,
    [sessionId]
  );

  log.info('[SoftwareLaunch] Session stopped', { sessionId, userId });
  return { success: true };
}

/**
 * Get active sessions for a user.
 * Also resolves stream URLs for running tasks that don't have one yet.
 */
async function getActiveSessions(userId) {
  log.info('[getActiveSessions] Called', { userId });
  const result = await db.query(
    `SELECT ss.id, ss.software_slug, ss.status, ss.started_at, ss.task_arn, ss.image_uri, ss.error,
            COALESCE(ga.port, sc.port, 6901) as app_port,
            COALESCE(ga.app_type, 'software') as app_type
     FROM software_sessions ss
     LEFT JOIN genofx_apps ga ON ga.slug = ss.software_slug
     LEFT JOIN genofx_apps sc ON sc.slug = ss.software_slug
     WHERE ss.user_id = $1 AND (
       ss.status IN ('running', 'launching')
       OR (ss.status IN ('failed', 'stopped') AND ss.stopped_at > NOW() - INTERVAL '5 minutes')
     )
     ORDER BY ss.started_at DESC`,
    [userId]
  );

  // Try to resolve stream URLs for ALL active sessions (launching + running)
  // When a launching session gets a stream URL, promote it to 'running'
  const sessions = [];
  for (const session of result.rows) {
    let streamUrl = null;

    // Only resolve stream URLs for active sessions, not failed/stopped ones
    if (session.task_arn && session.status !== 'failed' && session.status !== 'stopped') {
      const port = session.app_port || 6901;
      const isWebapp = session.app_type === 'webapp';
      streamUrl = await getTaskStreamUrl(session.task_arn, port, isWebapp, session.id);

      // Auto-promote: if session is 'launching' but we got a stream URL, update to 'running'
      if (streamUrl && session.status === 'launching') {
        await db.query(
          `UPDATE software_sessions SET status = 'running' WHERE id = $1 AND status = 'launching'`,
          [session.id]
        );
        session.status = 'running';
        log.info('[getActiveSessions] Promoted session to running', { sessionId: session.id, streamUrl });
      }

      // Check if task has STOPPED (failed to start) — mark session as failed with reason
      if (!streamUrl && session.status === 'launching') {
        try {
          const { DescribeTasksCommand } = require('@aws-sdk/client-ecs');
          const descResult = await ecsClient.send(new DescribeTasksCommand({
            cluster: ECS_CLUSTER,
            tasks: [session.task_arn],
          }));
          const task = descResult.tasks?.[0];
          if (task && task.lastStatus === 'STOPPED') {
            const reason = task.stoppedReason || task.containers?.[0]?.reason || 'Container stopped unexpectedly';
            await db.query(
              `UPDATE software_sessions SET status = 'failed', error = $2, stopped_at = NOW() WHERE id = $1`,
              [session.id, reason]
            );
            session.status = 'failed';
            session.error = reason;
            log.error('[getActiveSessions] Task STOPPED while launching', { sessionId: session.id, reason, taskArn: session.task_arn });
          } else if (task) {
            log.info('[getActiveSessions] Task still in state:', { sessionId: session.id, status: task.lastStatus, taskArn: session.task_arn });
          } else if (descResult.failures?.length) {
            // Task not found (cleaned up) — mark as failed
            const failReason = descResult.failures[0]?.reason || 'Task not found in ECS';
            await db.query(
              `UPDATE software_sessions SET status = 'failed', error = $2, stopped_at = NOW() WHERE id = $1`,
              [session.id, failReason]
            );
            session.status = 'failed';
            session.error = failReason;
            log.error('[getActiveSessions] Task MISSING from ECS', { sessionId: session.id, failReason });
          }
        } catch (descErr) {
          log.warn('[getActiveSessions] Failed to check task status', { sessionId: session.id, error: descErr.message });
        }
      }
    }
    sessions.push({ ...session, stream_url: streamUrl });
  }

  return sessions;
}

/**
 * Trigger a CodeBuild to build a new software image.
 * Called from CMS when adding new software.
 */
async function triggerSoftwareBuild({ softwareSlug, dockerfileContent, sourceUrl }) {
  const { CodeBuildClient, StartBuildCommand } = require('@aws-sdk/client-codebuild');
  const codebuild = new CodeBuildClient({ region: AWS_REGION });

  const command = new StartBuildCommand({
    projectName: 'genofx-cloud-os-build',
    environmentVariablesOverride: [
      { name: 'SOFTWARE_SLUG', value: softwareSlug, type: 'PLAINTEXT' },
      { name: 'ECR_REPO', value: ECR_BASE, type: 'PLAINTEXT' },
      { name: 'IMAGE_TAG', value: softwareSlug, type: 'PLAINTEXT' },
    ],
    // If sourceUrl provided, override source
    ...(sourceUrl ? { sourceLocationOverride: sourceUrl } : {}),
  });

  const result = await codebuild.send(command);
  log.info('[SoftwareLaunch] CodeBuild triggered', { softwareSlug, buildId: result.build?.id });

  return { buildId: result.build?.id, status: result.build?.buildStatus };
}

/**
 * Launch a software session co-located on an existing Fargate task.
 *
 * Instead of spinning up a new task, adds this app as a second container
 * to a new task def revision alongside the host app, then replaces the
 * running task (blue-green within the same session). The user's host
 * session is updated to the new task ARN; the new app gets its own
 * session record pointing to the same task via parent_session_id.
 *
 * @param {object} params
 * @param {string} params.userId
 * @param {string} params.hostSessionId - ID of the running session to join
 * @param {string} params.softwareSlug  - slug of the NEW app to add
 * @param {number} params.overridePort  - optional port override if conflict
 */
async function launchCoLocated({ userId, hostSessionId, softwareSlug, overridePort }) {
  // 1. Verify host session belongs to user and is running
  const hostResult = await db.query(
    `SELECT ss.*, COALESCE(ga.port, sc.port, 6901) as default_port,
            COALESCE(ga.docker_image, sc.docker_image) as host_image
     FROM software_sessions ss
     LEFT JOIN genofx_apps ga ON ga.slug = ss.software_slug
     LEFT JOIN genofx_apps sc ON sc.slug = ss.software_slug
     WHERE ss.id = $1 AND ss.user_id = $2 AND ss.status = 'running'`,
    [hostSessionId, userId]
  );
  if (!hostResult.rows[0]) throw Object.assign(new Error('Host session not found or not running'), { statusCode: 404 });
  const host = hostResult.rows[0];

  // 2. Resolve the new app's image + default port
  const newAppResult = await db.query(
    `SELECT docker_image, port FROM genofx_apps WHERE slug = $1 
     UNION ALL
     SELECT docker_image, port FROM genofx_apps WHERE slug = $1 
     LIMIT 1`,
    [softwareSlug]
  );
  if (!newAppResult.rows[0]) throw Object.assign(new Error(`App '${softwareSlug}' not found in catalog`), { statusCode: 404 });
  const newApp = newAppResult.rows[0];

  // 3. Determine port — use override if provided, otherwise new app's default
  const newPort = overridePort || newApp.port || 8080;
  const hostPort = host.container_port || host.default_port || 6901;
  if (newPort === hostPort && !overridePort) {
    throw Object.assign(
      new Error(`Port conflict: both apps want port ${newPort}. Specify a different port via overridePort.`),
      { statusCode: 409, conflictPort: newPort }
    );
  }

  // 4. Load user env vars for new app
  let newAppEnvVars = [];
  try {
    const cfg = await db.query(
      `SELECT env_vars FROM user_app_config WHERE user_id = $1 AND app_slug = $2`,
      [userId, softwareSlug]
    );
    if (cfg.rows[0]?.env_vars) {
      newAppEnvVars = Object.entries(cfg.rows[0].env_vars).map(([n, v]) => ({ name: n, value: String(v) }));
    }
  } catch {}

  // 5. Re-register task def with BOTH containers, same cpu/memory as host
  const newSessionId = require('uuid').v4();
  const taskDefName = `genofx-v2-${host.software_slug}-${softwareSlug}`.replace(/[^a-zA-Z0-9-]/g, '-').slice(0, 255);

  const commonEnv = [
    { name: 'GENOFX_USER_ID', value: String(userId) },
    { name: 'GENOFX_API_BASE', value: process.env.API_BASE || 'https://api.genofx.com' },
    { name: 'AWS_ACCESS_KEY_ID', value: process.env.R2_ACCESS_KEY_ID || '' },
    { name: 'AWS_SECRET_ACCESS_KEY', value: process.env.R2_SECRET_ACCESS_KEY || '' },
    { name: 'AWS_ENDPOINT_URL_S3', value: process.env.R2_ENDPOINT || '' },
    { name: 'AWS_DEFAULT_REGION', value: 'auto' },
  ];

  const registerResult = await ecsClient.send(new RegisterTaskDefinitionCommand({
    family: taskDefName,
    networkMode: 'awsvpc',
    requiresCompatibilities: ['FARGATE'],
    cpu: String(host.cpu_units || 512),
    memory: String(host.memory_mb || 1024),
    executionRoleArn: process.env.ECS_EXECUTION_ROLE_ARN || `arn:aws:iam::<account>:role/ecsTaskExecutionRole`,
    taskRoleArn: process.env.ECS_TASK_ROLE_ARN || `arn:aws:iam::<account>:role/ecsTaskExecutionRole`,
    volumes: [],
    containerDefinitions: [
      // Host container (existing app)
      {
        name: 'host-app',
        image: host.image_uri || host.host_image,
        portMappings: [{ containerPort: hostPort, hostPort: hostPort, protocol: 'tcp' }],
        essential: true,
        environment: [
          ...commonEnv,
          { name: 'GENOFX_SESSION_ID', value: hostSessionId },
          { name: 'GENOFX_APP_SLUG', value: host.software_slug },
          { name: 'GENOFX_S3_PREFIX', value: `users/${userId}/apps/${host.software_slug}` },
        ],
        logConfiguration: {
          logDriver: 'awslogs',
          options: {
            'awslogs-group': '/ecs/genofx-apps',
            'awslogs-region': AWS_REGION,
            'awslogs-stream-prefix': host.software_slug,
            'awslogs-create-group': 'true',
          },
        },
        stopTimeout: 120,
      },
      // New co-located container
      {
        name: 'coloc-app',
        image: newApp.docker_image,
        portMappings: [{ containerPort: newPort, hostPort: newPort, protocol: 'tcp' }],
        essential: false, // non-essential so host keeps running if this crashes
        environment: [
          ...commonEnv,
          { name: 'GENOFX_SESSION_ID', value: newSessionId },
          { name: 'GENOFX_APP_SLUG', value: softwareSlug },
          { name: 'GENOFX_S3_PREFIX', value: `users/${userId}/apps/${softwareSlug}` },
          { name: 'PORT', value: String(newPort) },
          ...newAppEnvVars,
        ],
        logConfiguration: {
          logDriver: 'awslogs',
          options: {
            'awslogs-group': '/ecs/genofx-apps',
            'awslogs-region': AWS_REGION,
            'awslogs-stream-prefix': softwareSlug,
            'awslogs-create-group': 'true',
          },
        },
        stopTimeout: 30,
      },
    ],
  }));

  const taskDefArn = registerResult.taskDefinition.taskDefinitionArn;

  // 6. Stop the old task (graceful — SIGTERM → 120s drain)
  try {
    await ecsClient.send(new StopTaskCommand({
      cluster: ECS_CLUSTER,
      task: host.task_arn,
      reason: `Co-location: adding ${softwareSlug}`,
    }));
  } catch (e) {
    log.warn('[CoLocate] Failed to stop host task gracefully', { error: e.message });
  }

  // 7. Start the new combined task
  const runResult = await ecsClient.send(new RunTaskCommand({
    cluster: ECS_CLUSTER,
    taskDefinition: taskDefArn,
    count: 1,
    networkConfiguration: {
      awsvpcConfiguration: {
        subnets: ECS_SUBNETS.length > 0 ? ECS_SUBNETS : undefined,
        securityGroups: ECS_SECURITY_GROUPS.length > 0 ? ECS_SECURITY_GROUPS : undefined,
        assignPublicIp: 'ENABLED',
      },
    },
    capacityProviderStrategy: [
      { capacityProvider: 'FARGATE_SPOT', weight: 4, base: 0 },
      { capacityProvider: 'FARGATE', weight: 1, base: 1 },
    ],
    tags: [
      { key: 'genofx:session', value: newSessionId },
      { key: 'genofx:user', value: String(userId) },
      { key: 'genofx:coloc', value: 'true' },
    ],
  }));

  const newTask = runResult.tasks?.[0];
  if (!newTask) throw new Error('Failed to start co-located task');

  const newTaskArn = newTask.taskArn;

  // 8. Update host session to point at new task ARN
  await db.query(
    `UPDATE software_sessions SET task_arn = $2, container_port = $3, status = 'launching' WHERE id = $1`,
    [hostSessionId, newTaskArn, hostPort]
  );

  // 9. Create session record for new co-located app
  await db.query(
    `INSERT INTO software_sessions
       (id, user_id, software_slug, status, image_uri, cpu_units, memory_mb, task_arn, container_port, parent_session_id, created_at, started_at)
     VALUES ($1, $2, $3, 'launching', $4, $5, $6, $7, $8, $9, NOW(), NOW())`,
    [newSessionId, userId, softwareSlug, newApp.docker_image,
     host.cpu_units || 512, host.memory_mb || 1024,
     newTaskArn, newPort, hostSessionId]
  );

  log.info('[CoLocate] Co-located app launched', { hostSessionId, newSessionId, softwareSlug, newPort });
  return { sessionId: newSessionId, hostSessionId, taskArn: newTaskArn, containerPort: newPort };
}

/**
 * Get all running Fargate instances visible to a user,
 * with app info — for the "Run on existing instance" picker.
 */
async function getRunningInstances(userId) {
  const result = await db.query(
    `SELECT
       ss.id as session_id,
       ss.software_slug,
       ss.task_arn,
       ss.cpu_units,
       ss.memory_mb,
       ss.started_at,
       ss.container_port,
       ss.parent_session_id,
       COALESCE(ga.name, sc.name, ss.software_slug) as app_name,
       COALESCE(ga.icon_url, '') as icon_url
     FROM software_sessions ss
     LEFT JOIN genofx_apps ga ON ga.slug = ss.software_slug
     LEFT JOIN genofx_apps sc ON sc.slug = ss.software_slug
     WHERE ss.user_id = $1
       AND ss.status = 'running'
       AND ss.parent_session_id IS NULL  -- only top-level host sessions
     ORDER BY ss.started_at DESC`,
    [userId]
  );

  // Group co-located apps by task ARN
  const colocResult = await db.query(
    `SELECT ss.software_slug, ss.parent_session_id, ss.container_port,
            COALESCE(ga.port, sc.port, ss.container_port, 6901) as default_port
     FROM software_sessions ss
     LEFT JOIN genofx_apps ga ON ga.slug = ss.software_slug
     LEFT JOIN genofx_apps sc ON sc.slug = ss.software_slug
     WHERE ss.user_id = $1 AND ss.status = 'running' AND ss.parent_session_id IS NOT NULL`,
    [userId]
  );

  // Map co-located apps to their host sessions
  const colocByHost = {};
  for (const row of colocResult.rows) {
    if (!colocByHost[row.parent_session_id]) colocByHost[row.parent_session_id] = [];
    colocByHost[row.parent_session_id].push(row);
  }

  return result.rows.map(r => ({
    ...r,
    coloc_apps: colocByHost[r.session_id] || [],
    used_ports: [r.container_port || 6901, ...(colocByHost[r.session_id] || []).map(c => c.container_port)],
  }));
}

// ─── SCHEDULED LAUNCH ────────────────────────────────────────────────────────

/**
 * Create or update a schedule for an app.
 * schedule_type: 'once' | 'daily' | 'weekly' | 'always_on'
 */
async function createSchedule({ userId, appSlug, scheduleType, cronExpr, runAt, cpu, memory, idleTimeoutMin, maxRuntimeMin }) {
  const db_ = require('../config/db');

  // Compute next_run_at
  let nextRunAt = null;
  if (scheduleType === 'once' && runAt) {
    nextRunAt = new Date(runAt).toISOString();
  } else if (scheduleType === 'always_on') {
    nextRunAt = new Date().toISOString(); // start immediately
  } else if (cronExpr) {
    // Parse cron to get next occurrence
    try {
      const parser = require('cron-parser');
      const interval = parser.parseExpression(cronExpr, { tz: 'UTC' });
      nextRunAt = interval.next().toISOString();
    } catch {}
  }

  const result = await db_.query(
    `INSERT INTO app_schedules
       (user_id, app_slug, schedule_type, cron_expr, run_at, cpu, memory, idle_timeout_min, max_runtime_min, next_run_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     RETURNING *`,
    [userId, appSlug, scheduleType, cronExpr || null, runAt || null,
     cpu || 512, memory || 1024, idleTimeoutMin || null, maxRuntimeMin || null, nextRunAt]
  );
  return result.rows[0];
}

async function getSchedules(userId) {
  const db_ = require('../config/db');
  const result = await db_.query(
    `SELECT s.*, COALESCE(ga.name, sc.name, s.app_slug) as app_name, COALESCE(ga.icon_url,'') as icon_url,
            (SELECT COUNT(*) FROM scheduled_runs sr WHERE sr.schedule_id = s.id) as run_count,
            (SELECT MAX(triggered_at) FROM scheduled_runs sr WHERE sr.schedule_id = s.id) as last_triggered
     FROM app_schedules s
     LEFT JOIN genofx_apps ga ON ga.slug = s.app_slug
     LEFT JOIN genofx_apps sc ON sc.slug = s.app_slug
     WHERE s.user_id = $1
     ORDER BY s.created_at DESC`,
    [userId]
  );
  return result.rows;
}

async function deleteSchedule(scheduleId, userId) {
  const db_ = require('../config/db');
  const result = await db_.query(
    `DELETE FROM app_schedules WHERE id = $1 AND user_id = $2 RETURNING id`,
    [scheduleId, userId]
  );
  if (!result.rows[0]) throw Object.assign(new Error('Schedule not found'), { statusCode: 404 });
  return { deleted: true };
}

async function pauseSchedule(scheduleId, userId) {
  const db_ = require('../config/db');
  const result = await db_.query(
    `UPDATE app_schedules SET status = CASE WHEN status='active' THEN 'paused' ELSE 'active' END
     WHERE id = $1 AND user_id = $2 RETURNING id, status`,
    [scheduleId, userId]
  );
  if (!result.rows[0]) throw Object.assign(new Error('Schedule not found'), { statusCode: 404 });
  return result.rows[0];
}

/**
 * Schedule runner — called every minute by the cron in server.js.
 * Fires launches for schedules whose next_run_at has passed.
 */
async function runScheduledLaunches() {
  const db_ = require('../config/db');
  let parser;
  try { parser = require('cron-parser'); } catch {}

  // Find all due schedules
  const due = await db_.query(
    `SELECT s.*, u.plan as tier
     FROM app_schedules s
     JOIN users u ON u.id = s.user_id
     WHERE s.status = 'active'
       AND s.next_run_at <= NOW()
       AND (s.schedule_type != 'once' OR s.run_at <= NOW())
     ORDER BY s.next_run_at ASC
     LIMIT 50`,
  );

  for (const schedule of due.rows) {
    const runId = require('uuid').v4();
    try {
      // Don't re-launch always_on if session already running
      if (schedule.schedule_type === 'always_on') {
        const existing = await db_.query(
          `SELECT id FROM software_sessions
           WHERE user_id = $1 AND software_slug = $2 AND status IN ('running','launching')`,
          [schedule.user_id, schedule.app_slug]
        );
        if (existing.rows.length > 0) {
          // Already running — push next check 1 min
          await db_.query(`UPDATE app_schedules SET next_run_at = NOW() + INTERVAL '1 minute' WHERE id = $1`, [schedule.id]);
          continue;
        }
      }

      // Launch
      const launchResult = await launchSoftware({
        userId: schedule.user_id,
        softwareSlug: schedule.app_slug,
        tier: schedule.tier || 'enterprise',
        cpu: schedule.cpu,
        memory: schedule.memory,
      });

      // Log run
      await db_.query(
        `INSERT INTO scheduled_runs (id, schedule_id, session_id, status) VALUES ($1, $2, $3, 'triggered')`,
        [runId, schedule.id, launchResult.sessionId]
      );

      // Advance schedule
      let nextRunAt = null;
      if (schedule.schedule_type === 'once') {
        // Mark completed
        await db_.query(`UPDATE app_schedules SET status='completed', last_run_at=NOW(), next_run_at=NULL WHERE id=$1`, [schedule.id]);
        continue;
      } else if (schedule.schedule_type === 'always_on') {
        nextRunAt = new Date(Date.now() + 60 * 1000).toISOString(); // recheck in 1 min
      } else if (schedule.cron_expr && parser) {
        try {
          const interval = parser.parseExpression(schedule.cron_expr, { tz: 'UTC', currentDate: new Date() });
          nextRunAt = interval.next().toISOString();
        } catch {}
      }

      await db_.query(
        `UPDATE app_schedules SET last_run_at=NOW(), next_run_at=$2 WHERE id=$1`,
        [schedule.id, nextRunAt]
      );

    } catch (err) {
      log.warn('[ScheduledLaunch] Failed to launch scheduled app', {
        scheduleId: schedule.id,
        appSlug: schedule.app_slug,
        error: err.message,
      });
      await db_.query(
        `INSERT INTO scheduled_runs (id, schedule_id, status, error) VALUES ($1, $2, 'failed', $3)`,
        [runId, schedule.id, err.message]
      );
      // For always_on, keep trying; for others, pause after repeated failures
      if (schedule.schedule_type !== 'always_on') {
        const failures = await db_.query(
          `SELECT COUNT(*) as cnt FROM scheduled_runs WHERE schedule_id=$1 AND status='failed' AND triggered_at > NOW() - INTERVAL '1 hour'`,
          [schedule.id]
        );
        if (parseInt(failures.rows[0]?.cnt || '0') >= 3) {
          await db_.query(`UPDATE app_schedules SET status='paused' WHERE id=$1`, [schedule.id]);
        }
      }
    }
  }
}

module.exports = {
  launchSoftware,
  launchCoLocated,
  stopSession,
  getActiveSessions,
  getRunningInstances,
  createSchedule,
  getSchedules,
  deleteSchedule,
  pauseSchedule,
  runScheduledLaunches,
  triggerSoftwareBuild,
};

