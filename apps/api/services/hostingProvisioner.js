/**
 * Hosting Provisioner v2 — AWS-native, pool-aware cluster provisioning.
 *
 * Creates EC2 instances with proper VPC, SG, IAM roles for Coolify.
 * Supports multiple pools (shared-small, shared-medium, dedicated, db, spot).
 */
const { log } = require('../utils/logger');
const db = require('../config/db');
const { encrypt } = require('../utils/encrypt');

const { EC2Client, RunInstancesCommand, DescribeInstancesCommand, DescribeImagesCommand, DescribeSecurityGroupsCommand, CreateSecurityGroupCommand, AuthorizeSecurityGroupIngressCommand, DescribeVpcsCommand, TerminateInstancesCommand, StopInstancesCommand } = require('@aws-sdk/client-ec2');

const REGION = process.env.HOSTING_REGION || 'ap-south-1';
const ec2 = new EC2Client({ region: REGION });

/**
 * Look up the latest Ubuntu 24.04 ARM64 AMI.
 */
async function getUbuntuArm64AMI() {
  const result = await ec2.send(new DescribeImagesCommand({
    Owners: ['amazon'],
    Filters: [
      { Name: 'name', Values: ['ubuntu/images/hvm-ssd-gp3/ubuntu-noble-24.04-arm64-server-*'] },
      { Name: 'virtualization-type', Values: ['hvm'] },
      { Name: 'architecture', Values: ['arm64'] },
    ],
  }));
  const sorted = (result.Images || []).sort((a, b) => new Date(b.CreationDate) - new Date(a.CreationDate));
  if (!sorted.length) throw new Error('No Ubuntu 24.04 ARM64 AMI found');
  return sorted[0].ImageId;
}

async function ensureDefaultVPC() {
  const result = await ec2.send(new DescribeVpcsCommand({ Filters: [{ Name: 'isDefault', Values: ['true'] }] }));
  if (!result.Vpcs?.length) throw new Error('No default VPC found in region');
  return result.Vpcs[0].VpcId;
}

async function ensureSecurityGroup(poolName, vpcId, description) {
  const sgName = `genofx-${poolName}-sg`;
  try {
    const existing = await ec2.send(new DescribeSecurityGroupsCommand({ GroupNames: [sgName] }));
    if (existing.SecurityGroups?.length) return existing.SecurityGroups[0].GroupId;
  } catch { /* not found */ }

  const sg = await ec2.send(new CreateSecurityGroupCommand({
    GroupName: sgName,
    Description: description || `GenofX ${poolName} pool`,
    VpcId: vpcId,
  }));
  const sgId = sg.GroupId;

  // Allow HTTPS from Cloudflare ranges, HTTP redirect, internal traffic
  await ec2.send(new AuthorizeSecurityGroupIngressCommand({
    GroupId: sgId,
    IpPermissions: [
      { IpProtocol: 'tcp', FromPort: 443, ToPort: 443, IpRanges: [{ CidrIp: '0.0.0.0/0', Description: 'HTTPS' }] },
      { IpProtocol: 'tcp', FromPort: 80, ToPort: 80, IpRanges: [{ CidrIp: '0.0.0.0/0', Description: 'HTTP' }] },
      { IpProtocol: 'tcp', FromPort: 8000, ToPort: 8000, IpRanges: [{ CidrIp: '0.0.0.0/0', Description: 'Coolify API/UI' }] },
      { IpProtocol: 'tcp', FromPort: 22, ToPort: 22, IpRanges: [{ CidrIp: '0.0.0.0/0', Description: 'SSH admin' }] },
      { IpProtocol: '-1', UserIdGroupPairs: [{ GroupId: sgId, Description: 'Intra-pool' }] },
    ],
  }));

  log.info('[provisioner] Created SG', { name: sgName, id: sgId });
  return sgId;
}

/**
 * Bootstrap script for Coolify on Ubuntu ARM64.
 */
function buildUserData() {
  // GenofX-native bootstrap: docker + nixpacks + OUR Traefik (gx-proxy) + genofx network.
  // No Coolify — the hosting engine talks to Docker directly over SSH.
  const s = [
    '#!/bin/bash',
    'set -e',
    'export DEBIAN_FRONTEND=noninteractive',
    'apt-get update && apt-get install -y curl ca-certificates git',
    '',
    '# Docker',
    'curl -fsSL https://get.docker.com | sh',
    'usermod -aG docker ubuntu',
    '',
    '# nixpacks builder binary (git-repo builds)',
    'curl -sSL https://nixpacks.com/install.sh | bash || true',
    '',
    '# genofx network (our containers + proxy share it)',
    'docker network create genofx 2>/dev/null || true',
    '',
    '# Our reverse proxy: Traefik v3 (same label recipe the engine emits).',
    '# LE certs persist at /opt/genofx/traefik/acme.json; dynamic config in /opt/genofx/traefik/dynamic.',
    'mkdir -p /opt/genofx/traefik/dynamic',
    'touch /opt/genofx/traefik/acme.json && chmod 600 /opt/genofx/traefik/acme.json',
    'docker run -d --name gx-proxy --restart always \\',
    '  -p 80:80 -p 443:443 \\',
    '  -v /opt/genofx/traefik:/traefik \\',
    '  -v /var/run/docker.sock:/var/run/docker.sock:ro \\',
    '  traefik:v3.6 \\',
    '  --ping=true --ping.entrypoint=http \\',
    '  --entrypoints.http.address=:80 \\',
    '  --entrypoints.https.address=:443 \\',
    '  --providers.file.directory=/traefik/dynamic/ \\',
    '  --providers.file.watch=true \\',
    '  --providers.docker=true \\',
    '  --providers.docker.exposedbydefault=false \\',
    '  --certificatesresolvers.letsencrypt.acme.httpchallenge=true \\',
    '  --certificatesresolvers.letsencrypt.acme.httpchallenge.entrypoint=http \\',
    '  --certificatesresolvers.letsencrypt.acme.storage=/traefik/acme.json \\',
    '  --api.insecure=false',
    '',
    '# catchall 503 for unknown hosts (same behaviour the old coolify-proxy had)',
    "cat > /opt/genofx/traefik/dynamic/catchall.yaml <<'GXEOF'",
    'http:',
    '  routers:',
    '    catchall:',
    '      entryPoints:',
    '        - http',
    '        - https',
    '      service: noop',
    '      rule: PathPrefix(`/`)',
    '      tls:',
    '        certResolver: letsencrypt',
    '      priority: -1000',
    '  services:',
    '    noop:',
    '      loadBalancer:',
    '        servers: {  }',
    'GXEOF',
    '',
    'mkdir -p /var/log/genofx',
    'echo "genofx-native bootstrap complete" > /var/log/genofx/bootstrap.log',
  ].join('\n');
  return Buffer.from(s).toString('base64');
}


/**
 * Provision a new node in a pool.
 */
async function provisionNode(poolName = 'shared-medium') {
  // Auto-scaling is OFF (decision, 2026-12-12). New machines were launched on Coolify, which no longer
  // runs, and never became usable. Turn on with HOSTING_AUTOSCALE=1 only after the node bootstrap is fixed.
  if (process.env.HOSTING_AUTOSCALE !== '1') {
    throw Object.assign(new Error('No free capacity on the hosting node. Auto-scaling is off; try again later or pick a smaller app size.'), { code: 'NO_CAPACITY' });
  }
  const start = Date.now();
  const { rows: pools } = await db.query('SELECT * FROM hosting_node_pools WHERE name=$1', [poolName]);
  if (!pools.length) throw new Error(`Unknown pool: ${poolName}`);
  const pool = pools[0];

  const vpcId = pool.vpc_id || process.env.HOSTING_VPC_ID || (await ensureDefaultVPC());
  const subnetId = pool.subnet_id || process.env.HOSTING_SUBNET_ID;
  if (!subnetId) throw new Error('No subnet configured. Set HOSTING_SUBNET_ID env var or pool.subnet_id');

  const sgId = await ensureSecurityGroup(pool.name, vpcId, `${pool.name} hosting pool`);
  const amiId = await getUbuntuArm64AMI();

  const runParams = {
    ImageId: amiId,
    InstanceType: pool.instance_type,
    MinCount: 1,
    MaxCount: 1,
    SubnetId: subnetId,
    SecurityGroupIds: [sgId],
    KeyName: 'genofx-provision-1789284612',
    BlockDeviceMappings: [{
      DeviceName: '/dev/sda1',
      Ebs: { VolumeSize: 20, VolumeType: 'gp3', DeleteOnTermination: true },
    }],
    UserData: buildUserData(),
    InstanceMarketOptions: pool.purchasing_option === 'spot' ? {
      MarketType: 'spot',
      SpotOptions: { SpotInstanceType: 'one-time', InstanceInterruptionBehavior: 'stop' },
    } : undefined,
  };

  log.info('[provisioner] Launching instance', { pool: pool.name, type: pool.instance_type, ami: amiId });

  let instanceId, publicIp, privateIp;
  try {
    const runResult = await ec2.send(new RunInstancesCommand(runParams));
    instanceId = runResult.Instances[0].InstanceId;

    for (let i = 0; i < 30; i++) {
      await new Promise(r => setTimeout(r, 5000));
      const desc = await ec2.send(new DescribeInstancesCommand({ InstanceIds: [instanceId] }));
      const inst = desc.Reservations[0].Instances[0];
      if (inst.State.Name === 'running') {
        publicIp = inst.PublicIpAddress;
        privateIp = inst.PrivateIpAddress;
        break;
      }
    }
    if (!publicIp) throw new Error('Instance did not start within 150s');
  } catch (e) {
    log.error('[provisioner] Launch failed', { error: e.message });
    throw e;
  }

  const coolifyUrl = `http://${privateIp}:8000`;
  const { rows } = await db.query(
    `INSERT INTO hosting_nodes (name, region, ram_total_mb, ram_committed_mb, status, pool_id, architecture, purchasing_option, coolify_url, coolify_token, aws_instance_id, vpc_id, subnet_id, security_group_id)
     VALUES ($1,$2,$3,0,'provisioning',$4,$5,$6,$7,$8,$9,$10,$11,$12)
     RETURNING id`,
    [`genofx-${pool.name}-${instanceId.slice(-6)}`, pool.region, pool.ram_total_mb, pool.id, pool.architecture, pool.purchasing_option,
     coolifyUrl, '', instanceId, vpcId, subnetId, sgId]
  );

  log.info('[provisioner] Node registered', { nodeId: rows[0].id, instanceId, pool: pool.name, durationMs: Date.now() - start });
  return { nodeId: rows[0].id, instanceId, publicIp, privateIp };
}

/**
 * Pick or provision a node for an app based on RAM.
 */
async function provisionForApp(ramMb, preferredPool = null) {
  let poolName = preferredPool;
  if (!poolName) {
    if (ramMb <= 512) poolName = 'shared-small';
    else if (ramMb <= 2048) poolName = 'shared-medium';
    else if (ramMb <= 4096) poolName = 'shared-large';
    else poolName = 'dedicated-xl';
  }

  const { rows: nodes } = await db.query(
    `SELECT id, name, ram_total_mb, ram_committed_mb, status, coolify_url, coolify_token, pool_id
     FROM hosting_nodes
     WHERE pool_id=(SELECT id FROM hosting_node_pools WHERE name=$1)
       AND status IN ('active','provisioning')
       AND (ram_total_mb - ram_committed_mb) >= $2
     ORDER BY ram_committed_mb DESC
     LIMIT 1`,
    [poolName, ramMb]
  );

  if (nodes.length && nodes[0].status === 'active') {
    return { node: nodes[0], newlyProvisioned: false };
  }

  const provisioned = await provisionNode(poolName);
  const { rows: fresh } = await db.query('SELECT * FROM hosting_nodes WHERE id=$1', [provisioned.nodeId]);
  return { node: fresh[0], newlyProvisioned: true };
}

// ═══════════════════════════════════════════════════════════════════════════
// SAFETY & COST PROTECTION
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Fleet health check — runs every 5 minutes.
 * 1. Marks nodes dead if their EC2 instance is terminated/stopped.
 * 2. Detects nodes stuck in 'provisioning' too long (>30 min).
 */
async function healthCheckFleet() {
  const { rows: nodes } = await db.query(
    "SELECT id, aws_instance_id, status, coolify_url, created_at FROM hosting_nodes WHERE status IN ('active','provisioning','full')"
  );
  if (!nodes.length) return;

  const instanceIds = nodes.map(n => n.aws_instance_id).filter(Boolean);
  if (!instanceIds.length) return;

  const desc = await ec2.send(new DescribeInstancesCommand({ InstanceIds: instanceIds }));
  const stateMap = new Map();
  for (const res of desc.Reservations || []) {
    for (const inst of res.Instances || []) {
      stateMap.set(inst.InstanceId, inst.State.Name);
    }
  }

  let dead = 0, stuck = 0;
  for (const node of nodes) {
    const state = stateMap.get(node.aws_instance_id);
    const ageMin = (Date.now() - new Date(node.created_at).getTime()) / 60000;

    if (state === 'terminated' || state === 'stopped' || state === 'shutting-down') {
      await db.query("UPDATE hosting_nodes SET status='terminated', updated_at=NOW() WHERE id=$1", [node.id]);
      log.warn('[provisioner] Node marked dead', { nodeId: node.id, instanceId: node.aws_instance_id, state });
      dead++;
    } else if (node.status === 'provisioning' && ageMin > 30) {
      await db.query("UPDATE hosting_nodes SET status='failed', last_error='Provisioning timeout (>30min)' WHERE id=$1", [node.id]);
      log.warn('[provisioner] Node stuck provisioning', { nodeId: node.id, ageMin: Math.round(ageMin) });
      stuck++;
    }
  }

  if (dead || stuck) {
    log.info('[provisioner] Fleet health check complete', { checked: nodes.length, dead, stuck });
  }
}

/**
 * Cleanup orphaned EC2 instances — instances running in our VPC that are NOT in hosting_nodes DB.
 * Runs hourly. Protects instances with Name tag NOT starting with 'genofx-'.
 */
async function cleanupOrphanedInstances() {
  const { rows: known } = await db.query("SELECT aws_instance_id FROM hosting_nodes WHERE aws_instance_id IS NOT NULL");
  const knownIds = new Set(known.map(r => r.aws_instance_id));

  const desc = await ec2.send(new DescribeInstancesCommand({
    Filters: [
      { Name: 'instance-state-name', Values: ['running', 'pending'] },
    ],
  }));

  const orphans = [];
  for (const res of desc.Reservations || []) {
    for (const inst of res.Instances || []) {
      const nameTag = inst.Tags?.find(t => t.Key === 'Name')?.Value || '';
      if (nameTag.startsWith('genofx-') && !knownIds.has(inst.InstanceId)) {
        orphans.push(inst.InstanceId);
      }
    }
  }

  if (!orphans.length) return;

  log.warn('[provisioner] Orphaned instances detected', { count: orphans.length, ids: orphans });

  // Safety: only terminate if older than 10 minutes (prevents killing brand-new instances)
  const safeToKill = [];
  for (const id of orphans) {
    const instDesc = await ec2.send(new DescribeInstancesCommand({ InstanceIds: [id] }));
    const inst = instDesc.Reservations[0].Instances[0];
    const ageMin = (Date.now() - new Date(inst.LaunchTime).getTime()) / 60000;
    if (ageMin > 10) safeToKill.push(id);
  }

  if (!safeToKill.length) return;

  log.warn('[provisioner] Terminating orphaned instances', { count: safeToKill.length, ids: safeToKill });
  await ec2.send(new TerminateInstancesCommand({ InstanceIds: safeToKill }));
}

/**
 * Node utilization analysis — logs warnings but does NOT auto-migrate during early stage.
 * A node running 1 app when it could run 4-5 is fine initially. We just log it.
 * Runs hourly.
 */
async function analyzeNodeUtilization() {
  const { rows: nodes } = await db.query(
    "SELECT id, ram_total_mb, ram_committed_mb, status, pool_id FROM hosting_nodes WHERE status='active'"
  );

  for (const node of nodes) {
    const { rows: apps } = await db.query(
      "SELECT COUNT(*) c FROM hosting_apps WHERE node_id=$1 AND status='running'",
      [node.id]
    );
    const appCount = parseInt(apps[0].c, 10);
    const utilization = node.ram_committed_mb / node.ram_total_mb;
    const capacityApps = Math.floor(node.ram_total_mb / 256);

    // Log underutilized nodes for visibility (but do NOT act on them during early stage)
    if (utilization < 0.25 && appCount > 0) {
      log.info('[provisioner] Node underutilized (early-stage OK)', {
        nodeId: node.id,
        utilizationPct: Math.round(utilization * 100),
        appCount,
        capacityApps,
        committedMb: node.ram_committed_mb,
        totalMb: node.ram_total_mb,
        note: 'Not consolidating during early stage — just logging for visibility',
      });
    }

    // Log nodes approaching capacity
    if (utilization > 0.8) {
      log.warn('[provisioner] Node near capacity', {
        nodeId: node.id,
        utilizationPct: Math.round(utilization * 100),
        appCount,
        committedMb: node.ram_committed_mb,
        totalMb: node.ram_total_mb,
      });
    }
  }
}

/**
 * Cost-optimization sweep — hourly.
 * - Terminates failed nodes older than 2 hours (waste)
 * - Stops idle nodes with 0 apps for >1 hour (can restart when needed)
 */
async function costOptimizationSweep() {
  // Terminate failed/provisioning nodes older than 2 hours
  const { rows: failed } = await db.query(
    "SELECT id, aws_instance_id, status, created_at FROM hosting_nodes WHERE status IN ('failed','provisioning') AND created_at < NOW() - INTERVAL '2 hours'"
  );
  for (const node of failed) {
    if (node.aws_instance_id) {
      try {
        await ec2.send(new TerminateInstancesCommand({ InstanceIds: [node.aws_instance_id] }));
        log.info('[provisioner] Terminated failed node', { nodeId: node.id, instanceId: node.aws_instance_id });
      } catch (e) {
        log.error('[provisioner] Failed to terminate failed node', { nodeId: node.id, error: e.message });
      }
    }
    await db.query("UPDATE hosting_nodes SET status='terminated' WHERE id=$1", [node.id]);
  }

  // Mark idle active nodes (0 running apps for >1 hour) as 'idle' — log only, don't stop during early stage
  const { rows: idleNodes } = await db.query(
    `SELECT n.id, n.aws_instance_id, n.created_at
     FROM hosting_nodes n
     WHERE n.status='active'
       AND n.created_at < NOW() - INTERVAL '1 hour'
       AND NOT EXISTS (SELECT 1 FROM hosting_apps a WHERE a.node_id=n.id AND a.status='running')`
  );
  for (const node of idleNodes) {
    log.info('[provisioner] Idle node detected (early-stage: logged, not stopped)', {
      nodeId: node.id, instanceId: node.aws_instance_id,
      note: 'Would stop this node in production. Keeping warm during early stage.',
    });
  }
}

module.exports = {
  buildUserData, provisionNode, provisionForApp, ensureSecurityGroup, getUbuntuArm64AMI,
  healthCheckFleet, cleanupOrphanedInstances, analyzeNodeUtilization, costOptimizationSweep,
};
