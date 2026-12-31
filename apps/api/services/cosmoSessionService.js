/**
 * Cosmo Session Service
 * 
 * Manages the lifecycle of Cloud OS container instances on Fargate.
 * - startSession: Launches a new Fargate task for a user's Cosmo
 * - stopSession: Sends SIGTERM to gracefully shut down (triggers S3 sync)
 * - getSession: Returns current session status and connection URL
 */
const { ECSClient, RunTaskCommand, StopTaskCommand, DescribeTasksCommand } = require('@aws-sdk/client-ecs');
const { EC2Client, DescribeSubnetsCommand, DescribeSecurityGroupsCommand } = require('@aws-sdk/client-ec2');
const db = require('../config/db');

const REGION = process.env.AWS_REGION || 'us-east-1';
const CLUSTER = process.env.ECS_CLUSTER || 'genofx-cloud-os';
const TASK_DEFINITION = process.env.ECS_TASK_DEFINITION || 'genofx-cosmo:1';
const S3_BUCKET = process.env.COSMO_S3_BUCKET || 'genofx-userdata';

const ecs = new ECSClient({ region: REGION });

/**
 * Start a new Cosmo session (Fargate task)
 */
async function startSession({ userId, cosmoId, accountId }) {
  if (!userId || !cosmoId) throw new Error('userId and cosmoId are required');

  // Check if there's already a running session for this cosmo
  const existing = await getSession({ cosmoId });
  if (existing && existing.status === 'RUNNING') {
    return existing; // Return existing session
  }

  // Get default VPC subnets (we'll use the first public subnet)
  const subnets = await getDefaultSubnets();
  const securityGroups = await getDefaultSecurityGroups();

  const s3Prefix = `users/${userId}/cosmos/${cosmoId}`;

  const params = {
    cluster: CLUSTER,
    taskDefinition: TASK_DEFINITION,
    launchType: 'FARGATE',
    count: 1,
    networkConfiguration: {
      awsvpcConfiguration: {
        subnets: subnets,
        securityGroups: securityGroups,
        assignPublicIp: 'ENABLED', // Needed for S3 access without NAT gateway
      },
    },
    overrides: {
      containerOverrides: [
        {
          name: 'cloud-os',
          environment: [
            { name: 'GENOFX_USER_ID', value: userId },
            { name: 'GENOFX_COSMO_ID', value: cosmoId },
            { name: 'GENOFX_ACCOUNT_ID', value: accountId || '' },
            { name: 'GENOFX_S3_BUCKET', value: S3_BUCKET },
            { name: 'GENOFX_S3_PREFIX', value: s3Prefix },
            { name: 'GENOFX_API_BASE', value: process.env.API_BASE_URL || 'https://api.genofx.com' },
          ],
        },
      ],
    },
    tags: [
      { key: 'genofx:cosmo_id', value: cosmoId },
      { key: 'genofx:user_id', value: userId },
    ],
  };

  const result = await ecs.send(new RunTaskCommand(params));
  const task = result.tasks?.[0];

  if (!task) {
    throw new Error('Failed to start Fargate task. Check ECS capacity.');
  }

  // Store session info in database
  const taskArn = task.taskArn;
  await db.query(
    `INSERT INTO cosmo_sessions (cosmo_id, user_id, task_arn, status, started_at)
     VALUES ($1, $2, $3, 'STARTING', NOW())
     ON CONFLICT (cosmo_id) DO UPDATE SET task_arn = $3, status = 'STARTING', started_at = NOW()`,
    [cosmoId, userId, taskArn]
  );

  return {
    cosmoId,
    taskArn,
    status: 'STARTING',
    connectionUrl: null, // Will be available once task is RUNNING
  };
}

/**
 * Stop a Cosmo session (sends SIGTERM, triggers S3 sync)
 */
async function stopSession({ cosmoId }) {
  const session = await getSession({ cosmoId });
  if (!session || !session.taskArn) {
    return { cosmoId, status: 'STOPPED' };
  }

  // Send StopTask (sends SIGTERM to container, which triggers genofx-shutdown.sh)
  await ecs.send(new StopTaskCommand({
    cluster: CLUSTER,
    task: session.taskArn,
    reason: 'User requested stop',
  }));

  // Update database
  await db.query(
    `UPDATE cosmo_sessions SET status = 'STOPPING', stopped_at = NOW() WHERE cosmo_id = $1`,
    [cosmoId]
  );

  return { cosmoId, status: 'STOPPING' };
}

/**
 * Get current session status
 */
async function getSession({ cosmoId }) {
  // Check database first
  const dbResult = await db.query(
    `SELECT task_arn, status, started_at, stopped_at FROM cosmo_sessions WHERE cosmo_id = $1`,
    [cosmoId]
  );

  if (dbResult.rows.length === 0) return null;

  const row = dbResult.rows[0];
  const taskArn = row.task_arn;

  // If we have a task ARN and status isn't STOPPED, check ECS for real status
  if (taskArn && row.status !== 'STOPPED') {
    try {
      const descResult = await ecs.send(new DescribeTasksCommand({
        cluster: CLUSTER,
        tasks: [taskArn],
      }));

      const task = descResult.tasks?.[0];
      if (task) {
        const ecsStatus = task.lastStatus; // PROVISIONING, PENDING, RUNNING, STOPPED

        // Get the public IP for connection URL
        let connectionUrl = null;
        if (ecsStatus === 'RUNNING') {
          const eni = task.attachments?.find(a => a.type === 'ElasticNetworkInterface');
          const eniDetail = eni?.details?.find(d => d.name === 'networkInterfaceId');
          // For now, we'll use the task's public IP + port 6080
          const publicIp = task.attachments?.[0]?.details?.find(d => d.name === 'privateIPv4Address')?.value;
          // Note: Getting public IP requires describing the ENI - simplified for now
          connectionUrl = publicIp ? `http://${publicIp}:6080` : null;
        }

        // Update DB with real status
        if (ecsStatus !== row.status) {
          await db.query(
            `UPDATE cosmo_sessions SET status = $1 WHERE cosmo_id = $2`,
            [ecsStatus, cosmoId]
          );
        }

        return {
          cosmoId,
          taskArn,
          status: ecsStatus,
          connectionUrl,
          startedAt: row.started_at,
        };
      }
    } catch (err) {
      // Task might be gone
      await db.query(
        `UPDATE cosmo_sessions SET status = 'STOPPED' WHERE cosmo_id = $1`,
        [cosmoId]
      );
    }
  }

  return {
    cosmoId,
    taskArn: row.task_arn,
    status: row.status,
    connectionUrl: null,
    startedAt: row.started_at,
    stoppedAt: row.stopped_at,
  };
}

// Helper: Get default VPC subnets
async function getDefaultSubnets() {
  const ec2 = new EC2Client({ region: REGION });
  const result = await ec2.send(new DescribeSubnetsCommand({
    Filters: [{ Name: 'default-for-az', Values: ['true'] }],
  }));
  return result.Subnets?.slice(0, 2).map(s => s.SubnetId) || [];
}

// Helper: Get default security group
async function getDefaultSecurityGroups() {
  const ec2 = new EC2Client({ region: REGION });
  const result = await ec2.send(new DescribeSecurityGroupsCommand({
    Filters: [{ Name: 'group-name', Values: ['default'] }],
  }));
  return result.SecurityGroups?.map(sg => sg.GroupId) || [];
}

module.exports = { startSession, stopSession, getSession };
