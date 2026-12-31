/**
 * Overflow Service — ECS Fargate auto-scaling for API
 *
 * Spins up additional backend instances on ECS Fargate when the
 * Lightsail instance is under load. Nginx on Lightsail proxies to them.
 *
 * Flow:
 * 1. Cron checks CPU/memory every 30s
 * 2. If load > 80% for 2 consecutive checks → launch ECS task
 * 3. Task starts, hits /api/health → marks itself alive in DB
 * 4. Nginx upstream file updated with new task IP
 * 5. If idle (no requests via upstream) for 15 min → stop task
 */

const { ECSClient, RunTaskCommand, StopTaskCommand, DescribeTasksCommand } = require('@aws-sdk/client-ecs');
const db = require('../config/db');
const { log } = require('../utils/logger');
const os = require('os');
const fs = require('fs');

const AWS_REGION = process.env.ECS_OVERFLOW_REGION || 'us-east-1';
const ECS_CLUSTER = process.env.ECS_OVERFLOW_CLUSTER || 'genofx-api-cluster';
const ECS_TASK_DEF = process.env.ECS_OVERFLOW_TASK_DEF || 'genofx-api-overflow';
const ECS_SUBNETS = (process.env.ECS_SUBNETS || '').split(',').filter(Boolean);
const ECS_SECURITY_GROUPS = (process.env.ECS_OVERFLOW_SG || '').split(',').filter(Boolean);
const NGINX_UPSTREAM_FILE = '/etc/nginx/conf.d/upstream-overflow.conf';
const MAX_OVERFLOW_TASKS = 3;
const SCALE_UP_THRESHOLD = 80; // CPU %
const IDLE_TIMEOUT_MS = 15 * 60 * 1000; // 15 min

const ecsClient = new ECSClient({ region: AWS_REGION });

// ─── State ───────────────────────────────────────────────────────────────────
let consecutiveHighLoad = 0;
let lastScaleUp = 0;

// ─── Scale Up ────────────────────────────────────────────────────────────────
async function scaleUp() {
  // Check current overflow count
  const active = await getActiveOverflowTasks();
  if (active.length >= MAX_OVERFLOW_TASKS) {
    log.warn('[Overflow] Max tasks reached:', MAX_OVERFLOW_TASKS);
    return null;
  }

  log.info('[Overflow] Launching new ECS task...');
  try {
    const result = await ecsClient.send(new RunTaskCommand({
      cluster: ECS_CLUSTER,
      taskDefinition: ECS_TASK_DEF,
      launchType: 'FARGATE',
      count: 1,
      networkConfiguration: {
        awsvpcConfiguration: {
          subnets: ECS_SUBNETS,
          securityGroups: ECS_SECURITY_GROUPS,
          assignPublicIp: 'ENABLED',
        },
      },
    }));

    const task = result.tasks?.[0];
    if (!task) throw new Error('No task returned');

    const taskArn = task.taskArn;
    log.info('[Overflow] Task launched:', taskArn);

    // Store in DB (IP will be updated when task becomes RUNNING)
    await db.query(
      `INSERT INTO overflow_instances (task_arn, status, launched_at) VALUES ($1, 'starting', NOW())`,
      [taskArn]
    ).catch(() => {});

    lastScaleUp = Date.now();
    return taskArn;
  } catch (e) {
    log.error('[Overflow] Launch failed:', e.message);
    return null;
  }
}

// ─── Scale Down ──────────────────────────────────────────────────────────────
async function scaleDown(taskArn) {
  try {
    await ecsClient.send(new StopTaskCommand({ cluster: ECS_CLUSTER, task: taskArn, reason: 'Idle timeout' }));
    await db.query(`DELETE FROM overflow_instances WHERE task_arn = $1`, [taskArn]).catch(() => {});
    log.info('[Overflow] Stopped:', taskArn);
    await updateNginxUpstream();
  } catch (e) {
    log.error('[Overflow] Stop failed:', e.message);
  }
}

// ─── Get Active Tasks ────────────────────────────────────────────────────────
async function getActiveOverflowTasks() {
  try {
    const r = await db.query(`SELECT * FROM overflow_instances WHERE status IN ('starting', 'running')`);
    return r.rows;
  } catch { return []; }
}

// ─── Update task IPs (poll ECS for RUNNING tasks) ────────────────────────────
async function refreshTaskIPs() {
  const tasks = await getActiveOverflowTasks();
  if (tasks.length === 0) return;

  const arns = tasks.map(t => t.task_arn).filter(Boolean);
  if (arns.length === 0) return;

  try {
    const desc = await ecsClient.send(new DescribeTasksCommand({ cluster: ECS_CLUSTER, tasks: arns }));
    for (const task of desc.tasks || []) {
      const eni = task.attachments?.find(a => a.type === 'ElasticNetworkInterface');
      const ipDetail = eni?.details?.find(d => d.name === 'publicIpv4Address' || d.name === 'privateIpv4Address');
      const ip = ipDetail?.value;
      const status = task.lastStatus === 'RUNNING' ? 'running' : task.lastStatus === 'STOPPED' ? 'stopped' : 'starting';

      if (ip && status === 'running') {
        await db.query(`UPDATE overflow_instances SET ip = $2, status = 'running', last_health_at = NOW() WHERE task_arn = $1`, [task.taskArn, ip]).catch(() => {});
      } else if (status === 'stopped') {
        await db.query(`DELETE FROM overflow_instances WHERE task_arn = $1`, [task.taskArn]).catch(() => {});
      }
    }
  } catch (e) {
    log.warn('[Overflow] Refresh IPs error:', e.message);
  }

  await updateNginxUpstream();
}

// ─── Update Nginx Upstream ───────────────────────────────────────────────────
async function updateNginxUpstream() {
  try {
    const tasks = await db.query(`SELECT ip FROM overflow_instances WHERE status = 'running' AND ip IS NOT NULL`).catch(() => ({ rows: [] }));
    const ips = tasks.rows.map(t => t.ip).filter(Boolean);

    // Write upstream config
    // ponytail: if no overflow tasks, upstream just has the local server
    const upstream = ips.length > 0
      ? `upstream genofx_api {\n  server 127.0.0.1:5000;\n${ips.map(ip => `  server ${ip}:5000;`).join('\n')}\n}\n`
      : `upstream genofx_api {\n  server 127.0.0.1:5000;\n}\n`;

    fs.writeFileSync(NGINX_UPSTREAM_FILE, upstream);
    // Reload nginx (non-blocking)
    require('child_process').exec('sudo nginx -s reload', () => {});
  } catch (e) {
    log.warn('[Overflow] Nginx update error:', e.message);
  }
}

// ─── Load Monitor (runs every 30s) ──────────────────────────────────────────
function checkLoad() {
  const cpus = os.cpus();
  const load = cpus.reduce((sum, cpu) => {
    const total = Object.values(cpu.times).reduce((a, b) => a + b, 0);
    const idle = cpu.times.idle;
    return sum + ((total - idle) / total) * 100;
  }, 0) / cpus.length;

  if (load > SCALE_UP_THRESHOLD) {
    consecutiveHighLoad++;
    if (consecutiveHighLoad >= 2 && Date.now() - lastScaleUp > 60000) {
      scaleUp().catch(() => {});
      consecutiveHighLoad = 0;
    }
  } else {
    consecutiveHighLoad = 0;
  }
}

// ─── Idle Cleanup (runs every 5 min) ────────────────────────────────────────
async function cleanupIdle() {
  try {
    const tasks = await db.query(
      `SELECT task_arn FROM overflow_instances WHERE status = 'running' AND last_health_at < NOW() - INTERVAL '15 minutes'`
    ).catch(() => ({ rows: [] }));

    for (const task of tasks.rows) {
      await scaleDown(task.task_arn);
    }
  } catch {}
}

// ─── Start Monitoring ────────────────────────────────────────────────────────
function start() {
  // Check load every 30s
  setInterval(checkLoad, 30000);
  // Refresh task IPs every 60s
  setInterval(refreshTaskIPs, 60000);
  // Cleanup idle every 5 min
  setInterval(cleanupIdle, 5 * 60000);
  log.info('[Overflow] Monitor started (threshold: ' + SCALE_UP_THRESHOLD + '%, max: ' + MAX_OVERFLOW_TASKS + ')');
}

module.exports = { scaleUp, scaleDown, getActiveOverflowTasks, refreshTaskIPs, start, checkLoad };
