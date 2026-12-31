/**
 * DB Provisioner Service v2 — Shared PostgreSQL + per-app databases.
 *
 * Strategy:
 *  1. One shared PostgreSQL container runs per node (deployed via Coolify dockerimage).
 *  2. For each app that requires_db, we CREATE DATABASE + CREATE USER via psql.
 *  3. The internal Docker network hostname is used for the connection string.
 *
 * This avoids the large-image pull issue and works with Coolify v4's API.
 */
const { log } = require('../utils/logger');
const db = require('../config/db');
const { decrypt } = require('../utils/encrypt');
const crypto = require('crypto');

function randomSecret(length = 24) {
  return crypto.randomBytes(length).toString('hex').slice(0, length);
}

/**
 * Ensure a shared PostgreSQL container exists on the node.
 * Returns the container name and internal hostname.
 */
async function ensureSharedPostgres(node) {
  const { rows: existing } = await db.query(
    "SELECT service_name, internal_hostname FROM hosting_app_databases WHERE app_uuid = 'SHARED_POSTGRES' AND node_id = $1 LIMIT 1",
    [node.id]
  );
  if (existing.length) {
    return { name: existing[0].service_name, hostname: existing[0].internal_hostname };
  }

  const token = decrypt(node.coolify_token);
  const http = require('http');
  const https = require('https');
  const { URL } = require('url');

  function requestPromise(urlStr, method = 'GET', headers = {}, body = null) {
    return new Promise((resolve, reject) => {
      const url = new URL(urlStr);
      const client = url.protocol === 'https:' ? https : http;
      const req = client.request(url, { method, headers: { 'Content-Type': 'application/json', 'User-Agent': 'GenofX-DbProv/1.0', ...headers }, timeout: 20000 }, (res) => {
        let data = '';
        res.on('data', chunk => data += chunk);
        res.on('end', () => {
          try { resolve({ status: res.statusCode, body: JSON.parse(data) }); }
          catch { resolve({ status: res.statusCode, body: data }); }
        });
      });
      req.on('error', reject);
      req.on('timeout', () => { req.destroy(); reject(new Error('timeout')); });
      if (body) req.write(typeof body === 'string' ? body : JSON.stringify(body));
      req.end();
    });
  }

  const pgPassword = randomSecret(32);
  const serviceName = `shared-postgres-${node.id.slice(0,8)}`;
  const internalHostname = `shared-postgres`;

  // Direct docker (Coolify-free): one shared postgres per node on the coolify network.
  const docker = require('./hosting/dockerAdapter');
  const { stdout: existingC } = await docker.sshExec(node, `docker ps --filter name=^/shared-postgres$ --format '{{.Names}}'`);
  if (!existingC.trim()) {
    await docker.sshExec(node,
      `docker run -d --name shared-postgres --restart always --network coolify ` +
      `-e POSTGRES_DB=genofx_shared -e POSTGRES_USER=genofx_admin -e POSTGRES_PASSWORD=${docker.shq(pgPassword)} ` +
      `-e PGDATA=/var/lib/postgresql/data/pgdata -v shared_pgdata_${node.id.slice(0,6)}:/var/lib/postgresql/data ` +
      `--memory 512m postgres:16-alpine`, { timeoutMs: 300000 });
  } else {
    // existing container: read the admin password from its env
    const { stdout: envOut } = await docker.sshExec(node, `docker inspect shared-postgres --format '{{range .Config.Env}}{{println .}}{{end}}' | grep POSTGRES_PASSWORD | cut -d= -f2`);
    const pw = envOut.trim();
    if (pw) {
      await db.query(
        `INSERT INTO hosting_app_databases (app_uuid, node_id, db_service_uuid, db_type, connection_env_key, service_name, internal_hostname, connection_url, created_at)
         VALUES ('SHARED_POSTGRES', $1, 'shared-postgres', 'postgresql', 'DATABASE_URL', $2, $3, $4, NOW())
         ON CONFLICT (app_uuid) DO NOTHING`,
        [node.id, serviceName, internalHostname, `postgresql://genofx_admin:${pw}@${internalHostname}:5432/genofx_shared`]);
      return { name: serviceName, hostname: internalHostname, password: pw, uuid: 'shared-postgres' };
    }
  }

  // wait for postgres readiness
  for (let i = 0; i < 30; i++) {
    const { stdout } = await docker.sshExec(node, `docker exec shared-postgres pg_isready -U genofx_admin -d genofx_shared 2>&1`).catch(() => ({ stdout: '' }));
    if (/accepting connections/.test(stdout)) break;
    await new Promise(r => setTimeout(r, 2000));
  }

  // Store reference
  await db.query(
    `INSERT INTO hosting_app_databases (app_uuid, node_id, db_service_uuid, db_type, connection_env_key, service_name, internal_hostname, connection_url, created_at)
     VALUES ('SHARED_POSTGRES', $1, 'shared-postgres', 'postgresql', 'DATABASE_URL', $2, $3, $4, NOW())
     ON CONFLICT (app_uuid) DO NOTHING`,
    [node.id, serviceName, internalHostname, `postgresql://genofx_admin:${pgPassword}@${internalHostname}:5432/genofx_shared`]);

  log.info('[dbProvisioner] Shared PostgreSQL created (direct docker)', { nodeId: node.id, serviceName });
  return { name: serviceName, hostname: internalHostname, password: pgPassword, uuid: 'shared-postgres' };
}

/**
 * Provision a companion database for a user app.
 */
async function provisionDatabase({ node, appUuid, dbType = 'postgresql', dbName }) {
  if (dbType !== 'postgresql') throw new Error('Only postgresql supported');

  const safeName = dbName.replace(/[^a-z0-9_-]/gi, '_').toLowerCase().slice(0, 32);
  const dbUser = `app_${safeName.slice(0,20)}`;
  const dbPassword = randomSecret(24);

  const { rows: shared } = await db.query(
    "SELECT service_name, internal_hostname, connection_url FROM hosting_app_databases WHERE app_uuid = 'SHARED_POSTGRES' AND node_id = $1 LIMIT 1",
    [node.id]
  );

  let pgInfo;
  if (shared.length) {
    const match = shared[0].connection_url.match(/postgresql:\/\/[^:]+:([^@]+)@/);
    pgInfo = { name: shared[0].service_name, hostname: shared[0].internal_hostname, password: match?.[1] };
  } else {
    pgInfo = await ensureSharedPostgres(node);
  }

  // Create DB + user via SSH + docker exec on the node
  const { execSync } = require('child_process');
  const path = require('path');
  const keyPath = require('./hosting/dockerAdapter').resolveKeyPath();
  let dbCreated = false;

  try {
    const { EC2Client, DescribeInstancesCommand } = require('@aws-sdk/client-ec2');
    const ec2 = new EC2Client({ region: process.env.HOSTING_REGION || 'ap-south-1' });
    const desc = await ec2.send(new DescribeInstancesCommand({ InstanceIds: [node.aws_instance_id] }));
    const publicIp = desc.Reservations?.[0]?.Instances?.[0]?.PublicIpAddress;
    if (!publicIp) throw new Error('Node has no public IP for SSH');

    // Discover the shared postgres container name on the node
    const containerName = execSync(
      `ssh -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o ConnectTimeout=10 -i ${keyPath} ubuntu@${publicIp} "docker ps --format '{{.Names}}' | grep -E 'shared-postgres|postgres' | grep -v coolify | head -1"`,
      { encoding: 'utf8', timeout: 20000 }
    ).trim();
    if (!containerName) throw new Error('Shared PostgreSQL container not found on node');

    log.info('[dbProvisioner] Provisioning DB via SSH', { nodeId: node.id, dbName: safeName, container: containerName });

    // Helper: run SQL via SSH → docker exec → psql
    const runSql = (sql) => {
      const escaped = sql.replace(/"/g, '\\"');
      const cmd = `ssh -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o ConnectTimeout=10 -i ${keyPath} ubuntu@${publicIp} "docker exec ${containerName} psql -U genofx_admin -d genofx_shared -c \\"${escaped}\\""`;
      return execSync(cmd, { encoding: 'utf8', timeout: 30000 });
    };

    // Create DB
    runSql(`SELECT 1 FROM pg_database WHERE datname = '${safeName}';`);
    runSql(`CREATE DATABASE "${safeName}";`);

    // Create user
    runSql(`SELECT 1 FROM pg_roles WHERE rolname = '${dbUser}';`);
    runSql(`CREATE USER "${dbUser}" WITH PASSWORD '${dbPassword}';`);

    // Grants
    runSql(`GRANT ALL PRIVILEGES ON DATABASE "${safeName}" TO "${dbUser}";`);
    // PostgreSQL 15+: grant schema public ownership so migrations work
    runSql(`ALTER DATABASE "${safeName}" OWNER TO "${dbUser}";`);
    runSql(`GRANT ALL ON SCHEMA public TO "${dbUser}";`);

    dbCreated = true;
    log.info('[dbProvisioner] DB + user created', { dbName: safeName, dbUser, nodeId: node.id });
  } catch (sshErr) {
    log.error('[dbProvisioner] SSH DB creation failed', { error: sshErr.message, nodeId: node.id });
  }
  // Never hand an app a database that was not created (the old fallback gave it the ADMIN password for a database
  // that did not exist - the app then failed later with a confusing error, and it held admin credentials).
  if (!dbCreated) throw new Error('The database could not be created on the server. Nothing was changed; try again in a minute.');

  const databaseUrl = `postgresql://${dbUser}:${dbPassword}@${pgInfo.hostname}:5432/${safeName}`;

  // Store mapping
  await db.query(
    `INSERT INTO hosting_app_databases (app_uuid, node_id, db_service_uuid, db_type, connection_env_key, service_name, internal_hostname, connection_url, created_at)
     VALUES ($1, $2, $3, 'postgresql', 'DATABASE_URL', $4, $5, $6, NOW())
     ON CONFLICT (app_uuid) DO UPDATE SET connection_url=$6, updated_at=NOW()`,
    [appUuid, node.id, pgInfo.uuid || null, pgInfo.name, pgInfo.hostname, databaseUrl]
  );

  return { DATABASE_URL: databaseUrl };
}

/**
 * Destroy companion DB for an app (soft — just removes the row; actual DB cleanup is async).
 */
async function destroyDatabase({ appUuid }) {
  await db.query("DELETE FROM hosting_app_databases WHERE app_uuid=$1", [appUuid]);
  return { ok: true };
}

module.exports = { provisionDatabase, destroyDatabase, ensureSharedPostgres };
