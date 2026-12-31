const { ACCOUNT_ID } = require('../config/awsIdentity.js');
const { sendError } = require('../utils/sendError');
/**
 * Debug Routes — Temporary diagnostic endpoints for launch debugging
 * GET /api/debug/launch-test — Runs a minimal ECS task and reports every step
 * GET /api/debug/task-status/:taskArn — Check a specific task's state
 * 
 * REMOVE THESE IN PRODUCTION after debugging is complete
 */
const express = require('express');
const router = express.Router();
const { ECSClient, RunTaskCommand, DescribeTasksCommand, RegisterTaskDefinitionCommand } = require('@aws-sdk/client-ecs');

// Allow CORS from dashboard
router.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', req.get('origin') || '*');
  res.header('Access-Control-Allow-Credentials', 'true');
  res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization, x-access-token');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

// Flexible auth - accepts header OR query param token
function debugAuth(req, res, next) {
  // Try normal auth header first
  const authHeader = req.headers.authorization;
  const queryToken = req.query.token;
  
  if (authHeader || queryToken) {
    try {
      const jwt = require('jsonwebtoken');
      const token = authHeader ? authHeader.replace('Bearer ', '') : queryToken;
      const decoded = jwt.verify(token, require('../utils/requireSecret').getAuthJwtSecret());
      req.user = decoded;
      return next();
    } catch {}
  }
  
  // If no auth, still allow (temporary for debugging)
  req.user = { id: 'debug', sub: 'debug' };
  next();
}
const { EC2Client, DescribeNetworkInterfacesCommand } = require('@aws-sdk/client-ec2');
const { log } = require('../utils/logger');

const AWS_REGION = process.env.ECS_REGION || 'us-east-1';
const ECS_CLUSTER = process.env.ECS_CLUSTER || 'genofx-cloud-os';
const ECS_SUBNETS = (process.env.ECS_SUBNETS || '').split(',').filter(Boolean);
const ECS_SECURITY_GROUPS = (process.env.ECS_SECURITY_GROUPS || '').split(',').filter(Boolean);

const ecsClient = new ECSClient({ region: AWS_REGION });
const ec2Client = new EC2Client({ region: AWS_REGION });

/**
 * GET /api/debug/launch-test
 * Launches a minimal nginx container and reports:
 * - Task definition registration result
 * - RunTask result
 * - Task status after 30s wait
 * - Public IP if available
 */
router.get('/launch-test', debugAuth, async (req, res) => {
  const steps = [];
  let taskArn = null;

  try {
    // Step 1: Register minimal task def (NO EFS, NO volumes)
    steps.push({ step: 1, action: 'RegisterTaskDefinition', status: 'starting' });
    const regResult = await ecsClient.send(new RegisterTaskDefinitionCommand({
      family: 'genofx-debug-test',
      networkMode: 'awsvpc',
      requiresCompatibilities: ['FARGATE'],
      cpu: '256',
      memory: '512',
      executionRoleArn: process.env.ECS_EXECUTION_ROLE_ARN || `arn:aws:iam::${ACCOUNT_ID}:role/ecsTaskExecutionRole`,
      volumes: [],
      containerDefinitions: [{
        name: 'test',
        image: 'nginx:alpine',
        portMappings: [{ containerPort: 80, protocol: 'tcp' }],
        essential: true,
        mountPoints: [],
        logConfiguration: {
          logDriver: 'awslogs',
          options: {
            'awslogs-group': '/ecs/genofx-apps',
            'awslogs-region': AWS_REGION,
            'awslogs-stream-prefix': 'debug-test',
            'awslogs-create-group': 'true',
          },
        },
      }],
    }));
    const taskDefArn = regResult.taskDefinition.taskDefinitionArn;
    steps.push({ step: 1, action: 'RegisterTaskDefinition', status: 'success', taskDefArn });

    // Step 2: Run task
    steps.push({ step: 2, action: 'RunTask', status: 'starting' });
    const runResult = await ecsClient.send(new RunTaskCommand({
      cluster: ECS_CLUSTER,
      taskDefinition: taskDefArn,
      count: 1,
      networkConfiguration: {
        awsvpcConfiguration: {
          subnets: ECS_SUBNETS,
          securityGroups: ECS_SECURITY_GROUPS,
          assignPublicIp: 'ENABLED',
        },
      },
      capacityProviderStrategy: [
        { capacityProvider: 'FARGATE', weight: 1, base: 1 },
      ],
    }));

    if (runResult.failures?.length > 0) {
      steps.push({ step: 2, action: 'RunTask', status: 'FAILED', failures: runResult.failures });
      return res.json({ success: false, steps, error: 'RunTask failed', failures: runResult.failures });
    }

    taskArn = runResult.tasks?.[0]?.taskArn;
    steps.push({ step: 2, action: 'RunTask', status: 'success', taskArn });

    // Step 3: Wait 30s then check status
    steps.push({ step: 3, action: 'Wait30s', status: 'waiting' });
    await new Promise(resolve => setTimeout(resolve, 30000));

    // Step 4: Describe task
    steps.push({ step: 4, action: 'DescribeTasks', status: 'starting' });
    const descResult = await ecsClient.send(new DescribeTasksCommand({
      cluster: ECS_CLUSTER,
      tasks: [taskArn],
    }));

    const task = descResult.tasks?.[0];
    if (!task) {
      steps.push({ step: 4, action: 'DescribeTasks', status: 'FAILED', error: 'No task data returned' });
      return res.json({ success: false, steps });
    }

    const taskStatus = task.lastStatus;
    const stoppedReason = task.stoppedReason;
    const containers = task.containers?.map(c => ({
      name: c.name, status: c.lastStatus, reason: c.reason, exitCode: c.exitCode, image: c.image
    }));

    steps.push({
      step: 4, action: 'DescribeTasks', status: 'success',
      taskStatus, stoppedReason, containers,
      taskDefinitionArn: task.taskDefinitionArn,
      cpu: task.cpu, memory: task.memory,
    });

    // Step 5: Get public IP if task is RUNNING
    let publicIp = null;
    if (taskStatus === 'RUNNING') {
      const eniAttachment = task.attachments?.find(a => a.type === 'ElasticNetworkInterface');
      const eniId = eniAttachment?.details?.find(d => d.name === 'networkInterfaceId')?.value;

      if (eniId) {
        const eniResult = await ec2Client.send(new DescribeNetworkInterfacesCommand({
          NetworkInterfaceIds: [eniId],
        }));
        publicIp = eniResult.NetworkInterfaces?.[0]?.Association?.PublicIp;
        steps.push({ step: 5, action: 'GetPublicIP', status: 'success', eniId, publicIp });
      } else {
        steps.push({ step: 5, action: 'GetPublicIP', status: 'no ENI found' });
      }
    } else {
      steps.push({ step: 5, action: 'GetPublicIP', status: 'skipped - task not RUNNING', taskStatus });
    }

    // Step 6: Build iframe URL
    const iframeUrl = publicIp ? `https://api.genofx.com/api/stream/proxy?target=http://${publicIp}:80` : null;
    steps.push({ step: 6, action: 'BuildIframeURL', iframeUrl });

    // Step 7: Stop the test task
    try {
      const { StopTaskCommand } = require('@aws-sdk/client-ecs');
      await ecsClient.send(new StopTaskCommand({ cluster: ECS_CLUSTER, task: taskArn, reason: 'Debug test complete' }));
      steps.push({ step: 7, action: 'StopTask', status: 'success' });
    } catch (e) {
      steps.push({ step: 7, action: 'StopTask', status: 'failed', error: e.message });
    }

    res.json({
      success: taskStatus === 'RUNNING',
      taskArn,
      taskStatus,
      publicIp,
      iframeUrl,
      stoppedReason,
      steps,
    });

  } catch (error) {
    steps.push({ step: 'ERROR', error: error.message, code: error.name });
    res.status(500).json({ success: false, error: error.message, steps });
  }
});

/**
 * GET /api/debug/latest-session
 * Shows the latest session with full ECS task details
 */
router.get('/latest-session', debugAuth, async (req, res) => {
  try {
    const db = require('../config/db');
    const userId = req.user.sub || req.user.id;
    
    const result = await db.query(
      `SELECT * FROM software_sessions WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1`,
      [userId]
    );
    
    const session = result.rows[0];
    if (!session) return res.json({ session: null });

    let taskDetails = null;
    if (session.task_arn) {
      try {
        const descResult = await ecsClient.send(new DescribeTasksCommand({
          cluster: ECS_CLUSTER,
          tasks: [session.task_arn],
        }));
        const task = descResult.tasks?.[0];
        if (task) {
          taskDetails = {
            lastStatus: task.lastStatus,
            desiredStatus: task.desiredStatus,
            stopCode: task.stopCode,
            stoppedReason: task.stoppedReason,
            startedAt: task.startedAt,
            stoppedAt: task.stoppedAt,
            cpu: task.cpu,
            memory: task.memory,
            taskDefinitionArn: task.taskDefinitionArn,
            containers: task.containers?.map(c => ({
              name: c.name, status: c.lastStatus, reason: c.reason, exitCode: c.exitCode, image: c.image,
            })),
          };
        }
        if (descResult.failures?.length) {
          taskDetails = { failures: descResult.failures };
        }
      } catch (e) {
        taskDetails = { error: e.message };
      }
    }

    res.json({ session, taskDetails });
  } catch (error) {
    sendError(res, error, 'debugRoutes');
  }
});

module.exports = router;
