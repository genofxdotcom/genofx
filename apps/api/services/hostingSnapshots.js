/**
 * Hosting snapshots: a saved copy of a hosted app's container filesystem, stored in R2.
 *
 * create:  docker commit the app's container on its node -> docker save | gzip -> file on this server -> R2 object.
 * deploy:  R2 object -> file on this server -> gunzip | docker load on the chosen node -> deploy as a new app.
 * Billing: snapshot bytes are added to the storage meter (services/hostingMeteringService.js), same rate as storage.
 * Limit: docker commit keeps the container's filesystem only. Volumes are not in a snapshot.
 */
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } = require('@aws-sdk/client-s3');
const db = require('../config/db');
const { log } = require('../utils/logger');
const docker = require('./hosting/dockerAdapter');

const BUCKET = process.env.R2_BUCKET || 'genofx-storage';
const TMP_DIR = process.env.HOSTING_SNAPSHOT_DIR || '/var/tmp/genofx-snapshots';
const r2 = new S3Client({
  region: process.env.R2_REGION || 'auto',
  endpoint: process.env.R2_ENDPOINT || 'https://a6332bc49fbc3227b1e13f1c09fdaec0.r2.cloudflarestorage.com',
  credentials: { accessKeyId: process.env.R2_ACCESS_KEY_ID, secretAccessKey: process.env.R2_SECRET_ACCESS_KEY },
});

let tableReady = null;
function ensureTable() {
  if (!tableReady) {
    tableReady = db.query(`
      CREATE TABLE IF NOT EXISTS hosting_snapshots (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id TEXT NOT NULL,
        app_id UUID,
        name TEXT NOT NULL,
        slug TEXT NOT NULL,
        image TEXT,
        port INT,
        ram_mb INT,
        env_vars JSONB,
        region TEXT,
        status TEXT NOT NULL DEFAULT 'creating',
        size_bytes BIGINT NOT NULL DEFAULT 0,
        r2_key TEXT,
        error TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`).then(() => fs.mkdirSync(TMP_DIR, { recursive: true }));
  }
  return tableReady;
}
ensureTable().catch((e) => log.error('[snapshots] table not ready', { error: e.message }));

/** Run a command on a node with its stdout or stdin tied to a local file. Resolves on exit code 0. */
async function runOnNode(node, cmd, { stdoutFile, stdinFile }) {
  const ip = await docker.resolveNodeIp(node.aws_instance_id, node.region);
  const outFd = stdoutFile ? fs.openSync(stdoutFile, 'w') : null;
  const inFd = stdinFile ? fs.openSync(stdinFile, 'r') : null;
  try {
    return await new Promise((resolve, reject) => {
      const args = ['-i', docker.resolveKeyPath(), '-o', 'StrictHostKeyChecking=no', '-o', 'UserKnownHostsFile=/dev/null',
        '-o', 'ConnectTimeout=15', '-o', 'ControlMaster=no', `${docker.SSH_USER}@${ip}`, cmd];
      const child = spawn('ssh', args, { stdio: [inFd ?? 'ignore', outFd ?? 'pipe', 'pipe'] });
      let err = '';
      if (child.stderr) child.stderr.on('data', (d) => { err = (err + d).slice(-800); });
      child.on('error', reject);
      child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`${cmd.slice(0, 60)} failed (${code}): ${err.trim().split('\n').slice(-3).join(' | ')}`))));
    });
  } finally {
    if (outFd !== null) fs.closeSync(outFd);
    if (inFd !== null) fs.closeSync(inFd);
  }
}

/** Start a snapshot of an app. Returns the row at once; the work runs in the background. */
async function createSnapshot({ userId, app, node, name }) {
  await ensureTable();
  const { rows } = await db.query(
    `INSERT INTO hosting_snapshots (user_id, app_id, name, slug, image, port, ram_mb, env_vars, region, status)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'creating') RETURNING *`,
    [String(userId), app.id, name || `${app.slug} snapshot`, app.slug, app.docker_image || null, app.port || null,
      app.ram_limit_mb, JSON.stringify(app.env_vars || {}), node.region]
  );
  const snap = rows[0];
  buildSnapshot(snap, app, node).catch((e) => log.error('[snapshots] build failed', { snapshot: snap.id, error: e.message }));
  return snap;
}

async function buildSnapshot(snap, app, node) {
  const tag = `gx-snap-${snap.id}:latest`;
  const file = path.join(TMP_DIR, `${snap.id}.tar.gz`);
  try {
    await docker.sshExec(node, `docker commit ${docker.shq(docker.containerName(app.slug))} ${docker.shq(tag)}`, { timeoutMs: 15 * 60 * 1000 });
    await runOnNode(node, `docker save ${tag} | gzip -1`, { stdoutFile: file });
    const size = fs.statSync(file).size;
    const key = `hosting-snapshots/${snap.user_id}/${snap.id}.tar.gz`;
    await r2.send(new PutObjectCommand({ Bucket: BUCKET, Key: key, Body: fs.createReadStream(file), ContentLength: size, ContentType: 'application/gzip' }));
    await db.query(`UPDATE hosting_snapshots SET status='ready', size_bytes=$2, r2_key=$3 WHERE id=$1`, [snap.id, size, key]);
    log.info('[snapshots] ready', { snapshot: snap.id, bytes: size });
  } catch (e) {
    await db.query(`UPDATE hosting_snapshots SET status='failed', error=$2 WHERE id=$1`, [snap.id, String(e.message).slice(0, 500)]);
    throw e;
  } finally {
    fs.promises.unlink(file).catch(() => {});
    docker.sshExec(node, `docker rmi ${docker.shq(tag)} >/dev/null 2>&1; true`).catch(() => {});
  }
}

/** Load a snapshot's image onto a node. Returns the local image name to deploy. */
async function loadOntoNode(snap, node) {
  await ensureTable();
  const file = path.join(TMP_DIR, `load-${snap.id}-${Date.now()}.tar.gz`);
  try {
    const obj = await r2.send(new GetObjectCommand({ Bucket: BUCKET, Key: snap.r2_key }));
    await new Promise((resolve, reject) => {
      const w = fs.createWriteStream(file);
      obj.Body.pipe(w);
      w.on('finish', resolve); w.on('error', reject); obj.Body.on('error', reject);
    });
    await runOnNode(node, 'gunzip -c | docker load', { stdinFile: file });
    return `gx-snap-${snap.id}:latest`;
  } finally {
    fs.promises.unlink(file).catch(() => {});
  }
}

async function deleteSnapshot(snap) {
  if (snap.r2_key) await r2.send(new DeleteObjectCommand({ Bucket: BUCKET, Key: snap.r2_key }));
  await db.query(`DELETE FROM hosting_snapshots WHERE id=$1`, [snap.id]);
}

module.exports = { ensureTable, createSnapshot, loadOntoNode, deleteSnapshot, BUCKET, r2 };
