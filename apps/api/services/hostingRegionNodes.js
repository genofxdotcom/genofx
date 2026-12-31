/**
 * Region nodes: a hosting node in a region the scheduler has no capacity in.
 *
 * Automatic, no manual steps: launch an EC2 instance in the region (Ubuntu 24.04 arm64, Docker and the
 * GenofX Traefik proxy from buildUserData), give it an Elastic IP (stable DNS target), wait until the proxy
 * runs over SSH, then mark the node active. Starts only when a user asks for that region (never idle).
 * The empty-node sweep (hostingNodeSweep) terminates it again when no app is left on it.
 */
const crypto = require('crypto');
const { execFile, execFileSync } = require('child_process');
const {
  EC2Client, DescribeKeyPairsCommand, ImportKeyPairCommand, DescribeVpcsCommand, DescribeSubnetsCommand,
  DescribeSecurityGroupsCommand, CreateSecurityGroupCommand, AuthorizeSecurityGroupIngressCommand,
  DescribeImagesCommand, RunInstancesCommand, DescribeInstancesCommand, AllocateAddressCommand,
  AssociateAddressCommand,
} = require('@aws-sdk/client-ec2');
const db = require('../config/db');
const { log } = require('../utils/logger');
const docker = require('./hosting/dockerAdapter');
const { buildUserData } = require('./hostingProvisioner');

const DEFAULT_REGION = 'ap-south-1';
const clients = new Map();
const launching = new Set(); // region|pool keys with a launch in flight (this process)

function ec2For(region) {
  if (!clients.has(region)) clients.set(region, new EC2Client({ region }));
  return clients.get(region);
}

/** Key pair per public key (name carries a fingerprint), imported into the region the first time. */
async function ensureKeyPair(ec2) {
  const pub = execFileSync('ssh-keygen', ['-y', '-f', docker.resolveKeyPath()], { encoding: 'utf8' }).trim();
  const name = `genofx-hosting-${crypto.createHash('sha256').update(pub).digest('hex').slice(0, 10)}`;
  try {
    await ec2.send(new DescribeKeyPairsCommand({ KeyNames: [name] }));
  } catch {
    await ec2.send(new ImportKeyPairCommand({ KeyName: name, PublicKeyMaterial: Buffer.from(pub) }));
  }
  return name;
}

async function ensureNetwork(ec2, region) {
  const vpcs = await ec2.send(new DescribeVpcsCommand({ Filters: [{ Name: 'isDefault', Values: ['true'] }] }));
  const vpcId = vpcs.Vpcs?.[0]?.VpcId;
  if (!vpcId) throw new Error(`No default VPC in ${region}`);
  const subs = await ec2.send(new DescribeSubnetsCommand({ Filters: [{ Name: 'vpc-id', Values: [vpcId] }, { Name: 'default-for-az', Values: ['true'] }] }));
  const subnetId = subs.Subnets?.[0]?.SubnetId;
  if (!subnetId) throw new Error(`No default subnet in ${region}`);
  const sgName = `genofx-hosting-${region}-sg`;
  let sgId;
  const found = await ec2.send(new DescribeSecurityGroupsCommand({ Filters: [{ Name: 'group-name', Values: [sgName] }, { Name: 'vpc-id', Values: [vpcId] }] }));
  if (found.SecurityGroups?.length) sgId = found.SecurityGroups[0].GroupId;
  else {
    sgId = (await ec2.send(new CreateSecurityGroupCommand({ GroupName: sgName, Description: 'GenofX hosting node', VpcId: vpcId }))).GroupId;
    await ec2.send(new AuthorizeSecurityGroupIngressCommand({
      GroupId: sgId,
      IpPermissions: [80, 443, 22].map((p) => ({ IpProtocol: 'tcp', FromPort: p, ToPort: p, IpRanges: [{ CidrIp: '0.0.0.0/0' }] })),
    }));
  }
  return { vpcId, subnetId, sgId };
}

async function ubuntuArm64Ami(ec2) {
  const r = await ec2.send(new DescribeImagesCommand({
    Owners: ['amazon'],
    Filters: [
      { Name: 'name', Values: ['ubuntu/images/hvm-ssd-gp3/ubuntu-noble-24.04-arm64-server-*'] },
      { Name: 'architecture', Values: ['arm64'] },
    ],
  }));
  const sorted = (r.Images || []).sort((a, b) => new Date(b.CreationDate) - new Date(a.CreationDate));
  if (!sorted.length) throw new Error('No Ubuntu 24.04 arm64 image');
  return sorted[0].ImageId;
}

async function waitRunning(ec2, instanceId) {
  for (let i = 0; i < 60; i++) {
    await new Promise((r) => setTimeout(r, 5000));
    const d = await ec2.send(new DescribeInstancesCommand({ InstanceIds: [instanceId] }));
    const inst = d.Reservations?.[0]?.Instances?.[0];
    if (inst?.State?.Name === 'running') return inst;
  }
  throw new Error(`Instance ${instanceId} did not reach running in 5 min`);
}

/** Launch the instance, attach an Elastic IP, register the node as 'provisioning'. */
async function launchRegionNode(region, poolName, opts = {}) {
  const { rows: pools } = await db.query('SELECT * FROM hosting_node_pools WHERE name=$1', [poolName]);
  if (!pools.length) throw new Error(`Unknown pool ${poolName}`);
  const pool = pools[0];
  const ec2 = ec2For(region);
  const keyName = await ensureKeyPair(ec2);
  const { vpcId, subnetId, sgId } = await ensureNetwork(ec2, region);
  const amiId = await ubuntuArm64Ami(ec2);

  const run = await ec2.send(new RunInstancesCommand({
    ImageId: amiId,
    InstanceType: pool.instance_type,
    MinCount: 1,
    MaxCount: 1,
    KeyName: keyName,
    SubnetId: subnetId,
    SecurityGroupIds: [sgId],
    BlockDeviceMappings: [{ DeviceName: '/dev/sda1', Ebs: { VolumeSize: 20, VolumeType: 'gp3', DeleteOnTermination: true } }],
    UserData: buildUserData(),
    TagSpecifications: [{ ResourceType: 'instance', Tags: [{ Key: 'Name', Value: `genofx-${poolName}-${region}` }, { Key: 'genofx-role', Value: 'hosting-node' }] }],
  }));
  const instanceId = run.Instances[0].InstanceId;
  const inst = await waitRunning(ec2, instanceId);

  // Elastic IP: the DNS target must not change when the instance is restarted.
  const alloc = await ec2.send(new AllocateAddressCommand({
    Domain: 'vpc',
    TagSpecifications: [{ ResourceType: 'elastic-ip', Tags: [{ Key: 'genofx-instance', Value: instanceId }] }],
  }));
  await ec2.send(new AssociateAddressCommand({ AllocationId: alloc.AllocationId, InstanceId: instanceId }));

  const { rows } = await db.query(
    `INSERT INTO hosting_nodes (name, region, ram_total_mb, ram_committed_mb, status, pool_id, architecture, purchasing_option,
       coolify_url, coolify_token, aws_instance_id, vpc_id, subnet_id, security_group_id, dedicated_app_id)
     VALUES ($1,$2,$3,0,'provisioning',$4,$5,$6,$7,'',$8,$9,$10,$11,$12) RETURNING *`,
    [`genofx-${opts.reservation ? 'dedicated' : poolName}-${region}-${instanceId.slice(-6)}`, region, pool.ram_total_mb, pool.id, pool.architecture,
      pool.purchasing_option, `region:${region}:${instanceId}`, instanceId, vpcId, subnetId, sgId, opts.reservation || null]
  );
  log.info('[region-node] launched', { region, instanceId, ip: alloc.PublicIp, privateIp: inst.PrivateIpAddress });
  return rows[0];
}

/**
 * One plain SSH command (no connection reuse). The adapter reuses SSH connections for 2 minutes, and a connection
 * opened before the bootstrap added the user to the docker group keeps the old group list. So the readiness
 * poll uses plain SSH until the bootstrap marker exists, and only then uses the adapter.
 */
function sshPlain(ip, cmd) {
  return new Promise((resolve, reject) => {
    execFile('ssh', ['-i', docker.resolveKeyPath(), '-o', 'StrictHostKeyChecking=no', '-o', 'UserKnownHostsFile=/dev/null',
      '-o', 'ConnectTimeout=15', '-o', 'ControlMaster=no', `${docker.SSH_USER}@${ip}`, cmd],
    { timeout: 30000 }, (err, stdout) => (err ? reject(err) : resolve(stdout)));
  });
}

/** Wait until the node's bootstrap finished and its Traefik proxy runs. Then the node is active. */
async function awaitReady(node, { attempts = 40, delayMs = 30000 } = {}) {
  for (let i = 0; i < attempts; i++) {
    await new Promise((r) => setTimeout(r, delayMs));
    try {
      const ip = await docker.resolveNodeIp(node.aws_instance_id, node.region);
      const boot = (await sshPlain(ip, 'test -f /var/log/genofx/bootstrap.log && echo yes || echo no')).trim();
      if (boot !== 'yes') continue;
      const { stdout } = await docker.sshExec(node, "docker inspect -f '{{.State.Running}}' gx-proxy 2>/dev/null || echo no", { timeoutMs: 30000, retries: 0 });
      if (stdout.trim() === 'true') {
        await db.query(`UPDATE hosting_nodes SET status='active', updated_at=NOW() WHERE id=$1`, [node.id]);
        log.info('[region-node] ready', { node: node.name, region: node.region });
        return true;
      }
    } catch { /* still booting */ }
  }
  await db.query(`UPDATE hosting_nodes SET status='failed', updated_at=NOW() WHERE id=$1`, [node.id]);
  log.error('[region-node] did not become ready', { node: node.name });
  return false;
}

/**
 * Make sure a node is starting in the region for this pool. Returns at once; the launch runs in the background.
 * The caller answers "starting, try again" when no node has room yet.
 */
async function ensureRegionNode(region, poolName) {
  if (region === DEFAULT_REGION) return { starting: false };
  const key = `${region}|${poolName}`;
  const { rows } = await db.query(
    `SELECT 1 FROM hosting_nodes n JOIN hosting_node_pools p ON n.pool_id=p.id
      WHERE n.region=$1 AND p.name=$2 AND n.status='provisioning' AND n.created_at > NOW() - interval '40 minutes' LIMIT 1`, [region, poolName]);
  if (rows.length || launching.has(key)) return { starting: true };
  launching.add(key);
  (async () => {
    try {
      const node = await launchRegionNode(region, poolName);
      await awaitReady(node);
    } catch (e) {
      log.error('[region-node] launch failed', { region, pool: poolName, error: e.message });
    } finally {
      launching.delete(key);
    }
  })();
  return { starting: true };
}

module.exports = { ensureRegionNode, launchRegionNode, awaitReady, ec2For, DEFAULT_REGION };
