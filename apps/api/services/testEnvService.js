/**
 * testEnvService.js — on-demand isolated test environment on an EC2 SPOT instance.
 *
 * This replaces the old (fictional) "PM2 test server on the prod box against the
 * prod DB" model, which referenced infrastructure that never existed
 * (/var/www/genofx/test-api, test/env branch, prod-test-api.genofx.com, a dead CF
 * Pages preview). A test env must be ISOLATED — so we launch a dedicated t4g.small
 * EC2 Spot instance, tag it, and tear it down on demand. The console (hosted on a
 * Cloudflare Worker) drives this purely through this backend API — the Worker never
 * touches AWS directly.
 *
 * State is tracked by EC2 tags (Role=genofx-test-env), so status survives restarts
 * and we never leak more than one running test instance.
 */
const { log } = require('../utils/logger');
const {
  EC2Client, RunInstancesCommand, DescribeInstancesCommand,
  TerminateInstancesCommand, DescribeImagesCommand, DescribeVpcsCommand,
  DescribeSecurityGroupsCommand, CreateSecurityGroupCommand, AuthorizeSecurityGroupIngressCommand,
} = require('@aws-sdk/client-ec2');

const REGION = process.env.HOSTING_REGION || 'ap-south-1';
const INSTANCE_TYPE = process.env.TEST_ENV_INSTANCE_TYPE || 't4g.small';
const TAG_ROLE = 'genofx-test-env';
const ec2 = new EC2Client({ region: REGION });

async function getUbuntuArm64AMI() {
  const r = await ec2.send(new DescribeImagesCommand({
    Owners: ['amazon'],
    Filters: [
      { Name: 'name', Values: ['ubuntu/images/hvm-ssd-gp3/ubuntu-noble-24.04-arm64-server-*'] },
      { Name: 'architecture', Values: ['arm64'] },
      { Name: 'virtualization-type', Values: ['hvm'] },
    ],
  }));
  const sorted = (r.Images || []).sort((a, b) => new Date(b.CreationDate) - new Date(a.CreationDate));
  if (!sorted.length) throw new Error('No Ubuntu 24.04 ARM64 AMI found');
  return sorted[0].ImageId;
}

async function defaultVpc() {
  const r = await ec2.send(new DescribeVpcsCommand({ Filters: [{ Name: 'isDefault', Values: ['true'] }] }));
  if (!r.Vpcs?.length) throw new Error('No default VPC');
  return r.Vpcs[0].VpcId;
}

async function ensureTestSG(vpcId) {
  const name = 'genofx-test-env-sg';
  try {
    const ex = await ec2.send(new DescribeSecurityGroupsCommand({ Filters: [{ Name: 'group-name', Values: [name] }] }));
    if (ex.SecurityGroups?.length) return ex.SecurityGroups[0].GroupId;
  } catch { /* create below */ }
  const sg = await ec2.send(new CreateSecurityGroupCommand({ GroupName: name, Description: 'GenofX test env', VpcId: vpcId }));
  await ec2.send(new AuthorizeSecurityGroupIngressCommand({
    GroupId: sg.GroupId,
    IpPermissions: [
      { IpProtocol: 'tcp', FromPort: 443, ToPort: 443, IpRanges: [{ CidrIp: '0.0.0.0/0', Description: 'HTTPS' }] },
      { IpProtocol: 'tcp', FromPort: 80, ToPort: 80, IpRanges: [{ CidrIp: '0.0.0.0/0', Description: 'HTTP' }] },
      { IpProtocol: 'tcp', FromPort: 5001, ToPort: 5001, IpRanges: [{ CidrIp: '0.0.0.0/0', Description: 'Test API' }] },
      { IpProtocol: 'tcp', FromPort: 22, ToPort: 22, IpRanges: [{ CidrIp: '0.0.0.0/0', Description: 'SSH' }] },
    ],
  }));
  log.info('[testenv] created SG', { id: sg.GroupId });
  return sg.GroupId;
}

function bootstrap() {
  return Buffer.from(`#!/bin/bash
set -e
export DEBIAN_FRONTEND=noninteractive
apt-get update && apt-get install -y curl git nodejs npm
mkdir -p /var/log/genofx
echo "$(date) test-env boot" > /var/log/genofx/testenv.log
# Minimal health responder on :5001 until the real app is deployed
cat > /root/health.js <<'EOF'
const http=require('http');http.createServer((q,s)=>{s.writeHead(200,{'Content-Type':'application/json'});s.end(JSON.stringify({overall:'healthy',env:'test',ts:Date.now()}))}).listen(5001);
EOF
nohup node /root/health.js >/var/log/genofx/health.log 2>&1 &
`).toString('base64');
}

// Find the current test-env instance (if any) via tags.
async function findInstance() {
  const r = await ec2.send(new DescribeInstancesCommand({
    Filters: [
      { Name: 'tag:Role', Values: [TAG_ROLE] },
      { Name: 'instance-state-name', Values: ['pending', 'running', 'stopping', 'stopped', 'shutting-down'] },
    ],
  }));
  for (const res of r.Reservations || []) {
    for (const inst of res.Instances || []) {
      if (['pending', 'running', 'stopping', 'stopped'].includes(inst.State.Name)) return inst;
    }
  }
  return null;
}

async function status() {
  const inst = await findInstance();
  if (!inst) {
    return { running: false, state: 'none', instanceId: null, publicIp: null, instanceType: INSTANCE_TYPE, capacity: 'spot', launchedAt: null, region: REGION };
  }
  const isSpot = inst.InstanceLifecycle === 'spot';
  return {
    running: inst.State.Name === 'running',
    state: inst.State.Name,
    instanceId: inst.InstanceId,
    publicIp: inst.PublicIpAddress || null,
    privateIp: inst.PrivateIpAddress || null,
    instanceType: inst.InstanceType,
    capacity: isSpot ? 'spot' : 'on-demand',
    launchedAt: inst.LaunchTime ? new Date(inst.LaunchTime).toISOString() : null,
    region: REGION,
    testApiUrl: inst.PublicIpAddress ? `http://${inst.PublicIpAddress}:5001` : null,
  };
}

async function start() {
  const existing = await findInstance();
  if (existing && ['pending', 'running'].includes(existing.State.Name)) {
    return { ok: true, message: 'Test environment already running', instanceId: existing.InstanceId };
  }
  const vpcId = await defaultVpc();
  const sgId = await ensureTestSG(vpcId);
  const amiId = await getUbuntuArm64AMI();

  const run = await ec2.send(new RunInstancesCommand({
    ImageId: amiId,
    InstanceType: INSTANCE_TYPE,
    MinCount: 1, MaxCount: 1,
    SecurityGroupIds: [sgId],
    InstanceMarketOptions: {
      MarketType: 'spot',
      SpotOptions: { SpotInstanceType: 'one-time', InstanceInterruptionBehavior: 'terminate' },
    },
    BlockDeviceMappings: [{ DeviceName: '/dev/sda1', Ebs: { VolumeSize: 20, VolumeType: 'gp3', DeleteOnTermination: true } }],
    UserData: bootstrap(),
    TagSpecifications: [{
      ResourceType: 'instance',
      Tags: [
        { Key: 'Role', Value: TAG_ROLE },
        { Key: 'Name', Value: 'genofx-test-env' },
        { Key: 'ManagedBy', Value: 'genofx-console' },
      ],
    }],
  }));
  const instanceId = run.Instances[0].InstanceId;
  log.info('[testenv] launched spot instance', { instanceId, type: INSTANCE_TYPE });
  return { ok: true, message: `Spot test environment launching (${INSTANCE_TYPE})`, instanceId, capacity: 'spot' };
}

async function stop() {
  const inst = await findInstance();
  if (!inst) return { ok: true, message: 'No test environment running' };
  await ec2.send(new TerminateInstancesCommand({ InstanceIds: [inst.InstanceId] }));
  log.info('[testenv] terminated', { instanceId: inst.InstanceId });
  return { ok: true, message: `Terminating test environment ${inst.InstanceId}`, instanceId: inst.InstanceId };
}

module.exports = { status, start, stop, REGION, INSTANCE_TYPE };
