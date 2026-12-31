/**
 * dockerAdapter.js — direct Docker control over SSH (the Coolify replacement).
 *
 * One adapter per hosting node. Everything is executed on the node over SSH
 * (ControlMaster-multiplexed so each command reuses a live connection instead
 * of paying a handshake). No HTTP API middleman: what we run is what Docker does.
 *
 * Node identity: hosting_nodes.aws_instance_id → EC2 DescribeInstances → public IP
 * (cached 10 min; on ECONNREFUSED we re-describe once in case of a reboot/new IP).
 *
 * All strings passed through shq() are single-quoted; nothing is interpolated raw.
 */

const { execFile } = require('child_process');
const path = require('path');
const fs = require('fs');
const { log } = require('../../utils/logger');

const REGION = process.env.HOSTING_REGION || 'ap-south-1';
const SSH_USER = process.env.HOSTING_SSH_USER || 'ubuntu';

// SSH key resolution (first that exists wins):
//   1. HOSTING_NODE_KEY            explicit path
//   2. HOSTING_NODE_KEY_B64        base64 PEM in env (ships via .env on every deploy)
//   3. repo paths                  backend/hosting-node-key.pem | backend/keys/hosting-node-key.pem
//   4. /var/www/genofx/shared/     the prod Lightsail box's durable location
let KEY_PATH = null;
function resolveKeyPath() {
  if (KEY_PATH) return KEY_PATH;
  const candidates = [];
  if (process.env.HOSTING_NODE_KEY) candidates.push(process.env.HOSTING_NODE_KEY);
  if (process.env.HOSTING_NODE_KEY_B64) {
    try {
      const tmp = path.join(require('os').tmpdir(), '.gx-node-key.pem');
      require('fs').writeFileSync(tmp, Buffer.from(process.env.HOSTING_NODE_KEY_B64, 'base64').toString('utf8'), { mode: 0o600 });
      candidates.push(tmp);
    } catch {}
  }
  candidates.push(path.join(__dirname, '../../hosting-node-key.pem'));
  candidates.push(path.join(__dirname, '../../keys/hosting-node-key.pem'));
  KEY_PATH = candidates.find(c => { try { return require('fs').statSync(c).isFile(); } catch { return false; } });
  if (!KEY_PATH) throw new Error('hosting SSH key not found (HOSTING_NODE_KEY / HOSTING_NODE_KEY_B64 / repo pem)');
  return KEY_PATH;
}
const SSH_TIMEOUT_MS = parseInt(process.env.HOSTING_SSH_TIMEOUT_MS || '60000', 10);

/** Public-IP cache per instanceId: { ip, at } */
const ipCache = new Map();
const IP_TTL_MS = 10 * 60 * 1000;

async function resolveNodeIp(instanceId, region) {
  const hit = ipCache.get(instanceId);
  if (hit && Date.now() - hit.at < IP_TTL_MS) return hit.ip;
  const { EC2Client, DescribeInstancesCommand } = require('@aws-sdk/client-ec2');
  const ec2 = new EC2Client({ region: region || REGION });
  const desc = await ec2.send(new DescribeInstancesCommand({ InstanceIds: [instanceId] }));
  const inst = desc.Reservations?.[0]?.Instances?.[0];
  const ip = inst?.PublicIpAddress;
  if (!ip) throw new Error(`Node ${instanceId} has no public IP (state=${inst?.State?.Name})`);
  ipCache.set(instanceId, { ip, at: Date.now() });
  return ip;
}

function dropIp(instanceId) { ipCache.delete(instanceId); }

/** shell-escape a value for use inside a remote double-quoted command */
function shq(v) {
  return String(v).replace(/(["\\$`])/g, '\\$1');
}

/**
 * Run a command on the node over SSH.
 * @param {object} node  hosting_nodes row (needs aws_instance_id)
 * @param {string} cmd   shell command (we wrap it; escape your args with shq)
 * @param {object} opts  { timeoutMs, retries }
 */
function sshExec(node, cmd, opts = {}) {
  const timeoutMs = opts.timeoutMs || SSH_TIMEOUT_MS;
  const retries = opts.retries ?? 1; // 1 silent retry (fresh IP) on conn refused
  const runOnce = (ip) => new Promise((resolve, reject) => {
    const socket = `/tmp/gx-ssh-${String(node.aws_instance_id || node.id).replace(/[^a-z0-9-]/gi, '')}`;
    const args = [
      '-i', resolveKeyPath(),
      '-o', 'StrictHostKeyChecking=no',
      '-o', 'UserKnownHostsFile=/dev/null',
      '-o', 'ConnectTimeout=15',
      '-o', `ControlMaster=auto`,
      '-o', `ControlPath=${socket}`,
      '-o', 'ControlPersist=120',
      `${SSH_USER}@${ip}`,
      cmd,
    ];
    execFile('ssh', args, { timeout: timeoutMs, maxBuffer: 16 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) {
        const e = new Error(`ssh(${cmd.slice(0, 80)}): ${err.message}\n${(stderr || '').split('\n').slice(-12).join('\n')}`.slice(0, 1600));
        e.code = err.code; e.stderr = stderr; e.stdout = stdout;
        reject(e);
      } else resolve({ stdout, stderr });
    });
  });

  return (async () => {
    const ip = await resolveNodeIp(node.aws_instance_id, node.region);
    try {
      return await runOnce(ip);
    } catch (e) {
      const connRefused = /ECONNREFUSED|Connection refused|Connection reset|Connection timed out|EHOSTUNREACH/i.test(e.message || '');
      if (retries >= 1 && connRefused) {
        dropIp(node.aws_instance_id);            // IP may have rotated after reboot
        const ip2 = await resolveNodeIp(node.aws_instance_id, node.region);
        return await runOnce(ip2);
      }
      throw e;
    }
  })();
}

/* ── Container name (DNS-safe, derived from the unique subdomain) ─────────── */
function containerName(subdomain) {
  return 'gx-' + String(subdomain).toLowerCase().replace(/[^a-z0-9-]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
}

/* ── Proxy network resolution ─────────────────────────────────────────────
 * Old nodes: Traefik runs as coolify-proxy on the `coolify` network.
 * Fresh nodes: gx-proxy on the `genofx` network (see hostingProvisioner).
 * The engine attaches app containers to whatever network the proxy is on —
 * resolved from the proxy container itself (most truthful), cached per node. */
const proxyNetworkCache = new Map();
async function proxyNetwork(node) {
  const key = node.aws_instance_id || node.id;
  if (proxyNetworkCache.has(key)) return proxyNetworkCache.get(key);
  for (const proxy of ['gx-proxy', 'coolify-proxy']) {
    try {
      const { stdout } = await sshExec(node, `docker inspect ${shq(proxy)} --format '{{range \$k, \$v := .NetworkSettings.Networks}}{{\$k}} {{end}}' 2>/dev/null`);
      const nets = stdout.trim().split(/\s+/).filter(Boolean);
      if (nets.length) {
        // prefer the genofx network when the proxy sits on both
        const net = nets.includes('genofx') ? 'genofx' : nets[0];
        proxyNetworkCache.set(key, net);
        return net;
      }
    } catch { /* try next */ }
  }
  throw new Error('No proxy container (gx-proxy/coolify-proxy) found on node');
}

/* ── Raw docker ────────────────────────────────────────────────────────────── */

/** docker ps -a --filter name=^x --format json */
async function inspectContainer(node, name) {
  const { stdout } = await sshExec(node,
    `docker inspect ${shq(name)} --format '{{json .}}' 2>/dev/null || docker ps -a --filter name=^/${shq(name)}$ --format '{{json .}}'`);
  const raw = stdout.trim().split('\n').filter(Boolean)[0];
  if (!raw) return null;
  const j = JSON.parse(raw);
  const st = j.State || {};
  const net = (j.NetworkSettings && j.NetworkSettings.Networks) || {};
  // pick the first non-default network IP (coolify network)
  let ip = null, network = null;
  for (const [n, cfg] of Object.entries(net)) { if (cfg.IPAddress) { ip = cfg.IPAddress; network = n; break; } }
  return {
    id: (j.Id || '').slice(0, 12),
    name: (j.Name || '').replace(/^\//, ''),
    state: st.Status,             // running|exited|restarting|created|paused|dead
    exitCode: st.ExitCode,
    restartCount: j.RestartCount || 0,
    oomKilled: !!st.OOMKilled,
    errorLine: st.Error || null,
    startedAt: st.StartedAt,
    finishedAt: st.FinishedAt,
    health: (st.Health && st.Health.Status) || null,
    ip, network,
    labels: j.Config?.Labels || {},
    env: j.Config?.Env || [],
    image: j.Config?.Image,
    restartPolicy: j.HostConfig?.RestartPolicy?.Name,
  };
}

async function dockerRun(node, opts) {
  // opts: { name, image, port, ramMb, env: {k:v}, labels: {k:v}, network, cmdArgs }
  const args = ['run', '-d', '--name', opts.name];
  if (opts.restartPolicy !== 'no') args.push('--restart', opts.restartPolicy || 'always');
  if (opts.ramMb) args.push('--memory', `${opts.ramMb}m`, '--memory-swap', `${opts.ramMb}m`);
  if (opts.port) args.push('--expose', String(opts.port)); // NEVER publish host ports
  for (const [k, v] of Object.entries(opts.env || {})) args.push('-e', `${k}=${v}`);
  for (const [k, v] of Object.entries(opts.labels || {})) args.push('--label', `${k}=${v}`);
  args.push('--network', opts.network || await proxyNetwork(node));
  args.push(opts.image);
  if (opts.cmdArgs) args.push(...opts.cmdArgs);
  const cmd = `docker ${args.map(a => `"${shq(a)}"`).join(' ')}`;
  const { stdout } = await sshExec(node, cmd);
  return stdout.trim();
}

/** Pre-pull an image so `docker run` is instant (a fresh 1GB image pull inside docker run
 * blows past the SSH command timeout and kills the run mid-pull — the postiz e2e failure). */
async function dockerPull(node, image, timeoutMs = 15 * 60 * 1000) {
  // locally-built tags (git builds) exist on the node — pull is a no-op for them
  const { stdout: local } = await sshExec(node, `docker image inspect ${shq(image)} --format exists 2>/dev/null`).catch(() => ({ stdout: '' }));
  if (local.trim() === 'exists') return 'local image';
  const { stdout, stderr } = await sshExec(node, `docker pull ${shq(image)} 2>&1`, { timeoutMs });
  const tail = (stdout || '').split('\n').filter(Boolean).slice(-3).join(' ');
  if (/not found|manifest unknown|pull access denied|invalid reference/i.test(tail + stderr)) {
    throw new Error(`Image pull failed: ${tail.slice(0, 200)}`);
  }
  return tail;
}

async function dockerStop(node, name, timeoutSec = 20) {
  await sshExec(node, `docker stop -t ${timeoutSec} ${shq(name)} 2>/dev/null; true`);
}

async function dockerRm(node, name) {
  await sshExec(node, `docker rm -f ${shq(name)} 2>/dev/null; true`);
}

async function dockerStopRetaining(node, name, newSuffix) {
  // stop old but keep it restorable: rename to {name}-old-{ts} with restart=no
  await sshExec(node, `docker rm -f ${shq(newSuffix)} 2>/dev/null; docker update --restart=no ${shq(name)} 2>/dev/null; docker rename ${shq(name)} ${shq(newSuffix)} && docker stop -t 25 ${shq(newSuffix)}`);
}

async function dockerReactivate(node, retainedName, originalName) {
  await sshExec(node, `docker rename ${shq(retainedName)} ${shq(originalName)} && docker start ${shq(originalName)} && docker update --restart=always ${shq(originalName)}`);
}

async function dockerLogs(node, name, tail = 200) {
  const { stdout } = await sshExec(node, `docker logs --tail ${parseInt(tail)} ${shq(name)} 2>&1`);
  return stdout;
}

async function dockerStats(node) {
  const { stdout } = await sshExec(node, `docker ps -q | xargs -r docker stats --no-stream --format '{{.Name}}\\t{{.MemUsage}}' 2>/dev/null`);
  return stdout.trim();
}

/* ── Files on the node (compose files, etc.) ─────────────────────────────── */
const NODE_ROOT = '/opt/genofx';

async function writeFile(node, remotePath, content) {
  const dir = remotePath.split('/').slice(0, -1).join('/');
  const cmd = "sudo mkdir -p " + shq(dir) + " && sudo chown -R " + SSH_USER + ":" + SSH_USER + " " + shq(dir) + " && cat > " + shq(remotePath) + " <<'GXEOF'\n" + content + "\nGXEOF";
  await sshExec(node, cmd);
}
async function readFile(node, remotePath) {
  const { stdout } = await sshExec(node, `cat ${shq(remotePath)} 2>/dev/null`);
  return stdout;
}

async function deleteFile(node, remotePath) {
  await sshExec(node, `sudo rm -f ${shq(remotePath)}`);
}

/* ── Compose stacks ───────────────────────────────────────────────────────── */

async function composeUp(node, composePath, projectName) {
  // composePath may be a single file or an array (platform config + routing override merged by docker)
  const files = Array.isArray(composePath) ? composePath : [composePath];
  const fArgs = files.map(f => `-f ${shq(f)}`).join(' ');
  const { stdout } = await sshExec(node,
    `docker compose -p ${shq(projectName)} ${fArgs} up -d --remove-orphans`, { timeoutMs: 600000 });
  return stdout;
}

async function composeDown(node, composePath, projectName) {
  const files = Array.isArray(composePath) ? composePath : [composePath];
  const fArgs = files.map(f => `-f ${shq(f)}`).join(' ');
  const { stdout } = await sshExec(node,
    `docker compose -p ${shq(projectName)} ${fArgs} down --remove-orphans 2>/dev/null; true`);
  return stdout;
}

/** list services of a compose project with their state */
async function composeStatus(node, projectName) {
  const { stdout } = await sshExec(node,
    `docker compose -p ${shq(projectName)} ls -a --format json 2>/dev/null || echo '[]'`);
  try {
    const arr = JSON.parse(stdout.trim() || '[]');
    if (!Array.isArray(arr)) return [];
    const out = [];
    for (const p of arr) {
      const each = await sshExec(node,
        `docker compose -p ${shq(projectName)} --project-directory ${shq(p.ConfigFiles ? path.dirname(p.ConfigFiles) : '.')} ps -a --format json 2>/dev/null`)
        .catch(() => null);
      if (!each) continue;
      for (const line of each.stdout.trim().split('\n').filter(Boolean)) {
        try { out.push(JSON.parse(line)); } catch {}
      }
    }
    return out;
  } catch { return []; }
}

/* ── Traefik route labels (the coolify-proxy router) ──────────────────────── */

/**
 * Build the full Traefik label set for one hostname→container port.
 * Mirrors the label recipe Coolify emits (verified against a live 200-OK app):
 * middlewares are defined AS LABELS on the container itself (docker-provider
 * middlewares) — an unqualified ref from a docker router resolves to @docker,
 * so file-provider middlewares are invisible to it (that dropped our routers).
 * Self-contained per container = no shared config to manage.
 */
function routeLabels(subdomain, port) {
  const host = `${subdomain}.genofx.app`;
  const r = `gx-${subdomain}`.toLowerCase().replace(/[^a-z0-9-]/g, '-');
  return {
    'traefik.enable': 'true',
    'traefik.docker.network': 'coolify', // multi-network containers: resolve the IP on the SHARED network
    // per-container middlewares (docker provider) — same definitions on every app, idempotent
    [`traefik.http.middlewares.${r}-redirect.redirectscheme.scheme`]: 'https',
    [`traefik.http.middlewares.${r}-redirect.redirectscheme.permanent`]: 'true',
    [`traefik.http.middlewares.${r}-gzip.compress`]: 'true',
    // http router → redirect to https
    [`traefik.http.routers.${r}-http.entryPoints`]: 'http',
    [`traefik.http.routers.${r}-http.rule`]: `Host(\`${host}\`) && PathPrefix(\`/\`)`,
    [`traefik.http.routers.${r}-http.service`]: `${r}-http`,
    [`traefik.http.routers.${r}-http.middlewares`]: `${r}-redirect`,
    // https router → gzip
    [`traefik.http.routers.${r}-https.entryPoints`]: 'https',
    [`traefik.http.routers.${r}-https.rule`]: `Host(\`${host}\`) && PathPrefix(\`/\`)`,
    [`traefik.http.routers.${r}-https.service`]: `${r}-https`,
    [`traefik.http.routers.${r}-https.middlewares`]: `${r}-gzip`,
    [`traefik.http.routers.${r}-https.tls`]: 'true',
    [`traefik.http.routers.${r}-https.tls.certresolver`]: 'letsencrypt',
    // services (each router gets its own service, as Coolify does)
    [`traefik.http.services.${r}-http.loadbalancer.server.port`]: String(port),
    [`traefik.http.services.${r}-https.loadbalancer.server.port`]: String(port),
  };
}

module.exports = {
  sshExec, shq, containerName, resolveNodeIp, dropIp, proxyNetwork,
  inspectContainer, dockerRun, dockerStop, dockerRm, dockerStopRetaining, dockerReactivate, dockerPull,
  dockerLogs, dockerStats,
  writeFile, readFile, deleteFile, NODE_ROOT,
  composeUp, composeDown, composeStatus,
  routeLabels,
  SSH_USER, resolveKeyPath,
};
