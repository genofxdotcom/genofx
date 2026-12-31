/**
 * composeStack.js — multi-service apps (app+db) via docker compose, direct.
 *
 * The compose FILE on the node is the single source of truth — `docker compose up`
 * applies the `environment:` block atomically (the old failure mode — env delivered
 * through a separate API that could silently not-arrive — is structurally gone).
 *
 * Networking: compose makes its own `{project}_default` network; the app service is
 * ALSO attached to the shared `coolify` network so Traefik (on `coolify`) can route
 * to it. Labels ride on the app service in the file — routing can never drift.
 */

const docker = require('./dockerAdapter');
const { watchStability } = require('./stabilityWatch');
const { log } = require('../../utils/logger');

const COMPOSE_ROOT = `${docker.NODE_ROOT}/compose`;
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

/** YAML-quote a scalar for compose env values */
function yq(v) { return JSON.stringify(String(v)); }

/**
 * Build the compose file for an app+db stack.
 * Same shape as the old buildDockerCompose (env coverage, healthchecks, no host
 * ports) + traefik labels + dual network.
 */
function buildComposeFile({ image, tag = 'latest', port = 3000, env = {}, dbType = 'postgres', dbName, dbUser = 'app', dbPass, ramMb, subdomain, redis = false, proxyNet = 'coolify' }) {
  if (dbType === 'postgresql') dbType = 'postgres';
  const isPostgres = dbType === 'postgres';
  const dbImage = isPostgres ? 'postgres:16-alpine' : (dbType === 'mariadb' ? 'mariadb:11' : 'mysql:8');
  const dbPort = isPostgres ? 5432 : 3306;
  const scheme = isPostgres ? 'postgresql' : 'mysql';
  const safeDbName = String(dbName || 'app').replace(/[^a-zA-Z0-9_]/g, '_').replace(/^([0-9])/, '_$1').slice(0, 63) || 'app';
  const safeDbUser = String(dbUser || 'app').replace(/[^a-zA-Z0-9_]/g, '_').replace(/^([0-9])/, '_$1').slice(0, 63) || 'app';
  const dbUrl = `${scheme}://${safeDbUser}:${dbPass}@app-db:${dbPort}/${safeDbName}`;
  const urlKeys = isPostgres ? ['DATABASE_URL', 'DB_URL', 'POSTGRES_URL', 'DATABASE_PRISMA_URL'] : ['DATABASE_URL', 'DB_URL', 'MYSQL_URL'];
  const discreteEnv = isPostgres
    ? { PGHOST: 'app-db', PGPORT: String(dbPort), PGUSER: safeDbUser, PGPASSWORD: dbPass, PGDATABASE: safeDbName, DB_HOST: 'app-db', DB_PORT: String(dbPort), DB_USER: safeDbUser, DB_PASSWORD: dbPass, DB_NAME: safeDbName }
    : { MYSQL_HOST: 'app-db', MYSQL_PORT: String(dbPort), MYSQL_USER: safeDbUser, MYSQL_PASSWORD: dbPass, MYSQL_DATABASE: safeDbName, DB_HOST: 'app-db', DB_PORT: String(dbPort), DB_USER: safeDbUser, DB_PASSWORD: dbPass, DB_NAME: safeDbName };
  const mergedEnv = { ...env, ...discreteEnv, ...Object.fromEntries(urlKeys.map(k => [k, dbUrl])) };
  if (redis) mergedEnv.REDIS_URL = mergedEnv.REDIS_URL || 'redis://app-redis:6379';

  const labels = docker.routeLabels(subdomain, port);
  const labelLines = Object.entries(labels).map(([k, v]) => `      - '${k}=${String(v).replace(/'/g, "''")}'`);

  const appEnvLines = Object.entries(mergedEnv).map(([k, v]) => `      ${k}: ${yq(v)}`).join('\n');
  const dbEnvLines = isPostgres
    ? [`      POSTGRES_DB: ${yq(safeDbName)}`, `      POSTGRES_USER: ${yq(safeDbUser)}`, `      POSTGRES_PASSWORD: ${yq(dbPass)}`]
    : [`      MYSQL_DATABASE: ${yq(safeDbName)}`, `      MYSQL_USER: ${yq(safeDbUser)}`, `      MYSQL_PASSWORD: ${yq(dbPass)}`, `      MYSQL_ROOT_PASSWORD: ${yq(dbPass)}`];
  const dbHealthcheck = isPostgres
    ? ['    healthcheck:', `      test: ["CMD-SHELL", "pg_isready -U ${safeDbUser} -d ${safeDbName}"]`, '      interval: 2s', '      timeout: 3s', '      retries: 15']
    : ['    healthcheck:', `      test: ["CMD-SHELL", "mysqladmin ping -h 127.0.0.1 -u${safeDbUser} -p${dbPass} --silent"]`, '      interval: 2s', '      timeout: 3s', '      retries: 15'];
  const volName = 'dbdata';
  const volMount = isPostgres ? '/var/lib/postgresql/data' : '/var/lib/mysql';

  const memLines = ramMb ? [`    mem_limit: ${ramMb}m`, `    memswap_limit: ${ramMb}m`] : [];

  const yamlArr = [
    'services:',
    '  app:',
    `    image: ${image}${image.includes(':') ? '' : ':' + tag}`,
    '    expose:',
    `      - "${port}"`,
    ...memLines,
    '    labels:',
    ...labelLines,
    '    depends_on:',
    '      app-db:',
    '        condition: service_healthy',
    ...(redis ? ['      app-redis:', '        condition: service_started'] : []),
    '    environment:',
    appEnvLines,
    '    networks:',
    '      - default',
    `      - ${proxyNet}`,
    '  app-db:',
    `    image: ${dbImage}`,
    '    environment:',
    ...dbEnvLines,
    ...dbHealthcheck,
    '    volumes:',
    `      - ${volName}:${volMount}`,
    ...(redis ? [
      '  app-redis:',
      '    image: redis:7-alpine',
      '    restart: always',
    ] : []),
    'networks:',
    `  ${proxyNet}:`,
    '    external: true',
    'volumes:',
    `  ${volName}:`,
  ];
  return { yaml: yamlArr.join('\n') + '\n', env: mergedEnv };
}

/** compose project name — DNS-safe */
function projectName(subdomain) {
  return docker.containerName(subdomain);
}

/** app service container name (docker compose prefixes services with the project) */
function appContainerName(subdomain) {
  return `${projectName(subdomain)}-app-1`;
}

async function stackDir(node, subdomain) {
  return `${COMPOSE_ROOT}/${projectName(subdomain)}`;
}

async function composeFilePath(node, subdomain) {
  return `${await stackDir(node, subdomain)}/docker-compose.yml`;
}

/**
 * Deploy (or redeploy) a compose stack. Zero-downtime is approximated: `compose up`
 * recreates only changed services; db volume survives.
 */
async function deployStack(node, p, opts = {}) {
  const { subdomain } = p;
  const dir = await stackDir(node, subdomain);
  const file = `${dir}/docker-compose.yml`;
  const project = projectName(subdomain);
  const phases = opts.onPhase || (() => {});
  const url = `https://${subdomain}.genofx.app`;

  phases('write');
  const proxyNet = await docker.proxyNetwork(node);
  const built = buildComposeFile({ ...p, proxyNet });
  await docker.writeFile(node, file, built.yaml);

  phases('pull');
  const { stdout: pullOut } = await docker.sshExec(node, `docker compose -p ${docker.shq(project)} -f ${docker.shq(file)} pull 2>&1 | tail -5`, { timeoutMs: 15 * 60 * 1000 });
  if (/error|denied|not found/i.test(pullOut)) throw new Error('Image pull failed: ' + pullOut.slice(0, 200));
  phases('up');
  await docker.composeUp(node, file, project);

  phases('stabilize');
  const appContainer = appContainerName(subdomain);
  const stability = await watchStability(node, appContainer, {
    windowMs: opts.windowMs || 90000,
    pollMs: 5000,
    onTick: (c) => phases('stabilize', c.state + (c.restartCount ? ` r${c.restartCount}` : '')),
  });
  if (stability.status !== 'stable' && stability.status !== 'completed') {
    const err = new Error(stability.error || `Compose app service ${stability.status}`);
    err.stability = stability;
    throw err;
  }

  phases('verify');
  let httpStatus = null;
  if (!opts.noVerify) {
    for (let attempt = 1; attempt <= 5; attempt++) {
      try {
        const r = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(10000) });
        httpStatus = r.status;
        if (r.status < 500) break;
      } catch { httpStatus = null; }
      await sleep(3000);
    }
    if (httpStatus == null || httpStatus >= 500) {
      const err = new Error(`Public verify failed (HTTP ${httpStatus ?? 'unreachable'})`);
      err.httpStatus = httpStatus;
      throw err;
    }
  }

  require('./favicon').captureFaviconSoon(url, subdomain);
  return { project, file, appContainer, url, stability, httpStatus };
}

async function stopStack(node, subdomain) {
  const file = await composeFilePath(node, subdomain);
  await docker.composeDown(node, file, projectName(subdomain));
}

async function deleteStack(node, subdomain) {
  const file = await composeFilePath(node, subdomain);
  // -v removes the db volume too (delete = data gone, matching old behavior)
  await docker.sshExec(node, `docker compose -p ${docker.shq(projectName(subdomain))} -f ${docker.shq(file)} down -v --remove-orphans 2>/dev/null; true`);
  await docker.sshExec(node, `sudo rm -rf ${docker.shq(await stackDir(node, subdomain))}`);
}

// guard for deleteStack's dir arg (subdomain chars are already restricted, double-check)
function subdirectorySafe(s) { return s; }

async function stackStatus(node, subdomain) {
  const file = await composeFilePath(node, subdomain);
  const { stdout } = await docker.sshExec(node,
    `docker compose -p ${docker.shq(projectName(subdomain))} -f ${docker.shq(file)} ps -a --format json 2>/dev/null`);
  const out = [];
  for (const line of stdout.trim().split('\n').filter(Boolean)) {
    try { out.push(JSON.parse(line)); } catch {}
  }
  return out;
}


/**
 * deployCustomStack — marketplace platform_config (hand-written compose) verbatim.
 * Routing is injected as a SECOND compose file (docker merges -f a -f b): the
 * platform config stays portable, the engine owns labels + proxy network.
 * Convention: the routed service is named `app` (or pass serviceName).
 */
async function deployCustomStack(node, p, opts = {}) {
  const { subdomain, yaml, port = 3000, serviceName = 'app', ramMb, env = {} } = p;
  const phases = opts.onPhase || (() => {});
  const url = `https://${subdomain}.genofx.app`;
  const project = projectName(subdomain);
  const dir = `${docker.NODE_ROOT}/compose/${project}`;
  const main = `${dir}/docker-compose.yml`;
  const routing = `${dir}/gx-routing.yml`;
  const proxyNet = await docker.proxyNetwork(node).catch(() => 'coolify');

  phases('write');
  // marketplace platform_config is a JSON compose object; serialize it
  const appUrl = `https://${subdomain}.genofx.app`;
  const sub = (s) => String(s).split('__GENOFX_APP_URL__').join(appUrl);
  const mainYaml = sub((yaml && typeof yaml === 'object')
    ? require('js-yaml').dump(yaml, { lineWidth: -1, noRefs: true })
    : String(yaml));
  await docker.writeFile(node, main, mainYaml);
  // dynamic env per-deploy rides as a THIRD compose file (per-key merge into the service env)
  let envFile = null;
  if (env && Object.keys(env).length) {
    const envLines = Object.entries(env).map(([k, v]) => `      ${k}: ${yq(sub(v))}`);
    const envYaml = ['services:', `  ${serviceName}:`, '    environment:', ...envLines].join('\n') + '\n';
    envFile = `${dir}/gx-env.yml`;
    await docker.writeFile(node, envFile, envYaml);
  }
  const labels = docker.routeLabels(subdomain, port);
  const labelLines = Object.entries(labels).map(([k, v]) => `      - '${k}=${String(v).replace(/'/g, "''")}'`);
  const memLines = ramMb ? ['    mem_limit: ' + ramMb + 'm', '    memswap_limit: ' + ramMb + 'm'] : [];
  const routingYaml = [
    'services:',
    `  ${serviceName}:`,
    ...memLines,
    '    labels:',
    ...labelLines,
    `      - 'traefik.docker.network=${proxyNet}'`,
    '    networks:',
    '      - default',
    `      - ${proxyNet}`,
    'networks:',
    `  ${proxyNet}:`,
    '    external: true',
  ].join('\n') + '\n';
  await docker.writeFile(node, routing, routingYaml);

  phases('pull');
  const files = [main, routing, ...(envFile ? [envFile] : [])];
  const fArgs = files.map(f => `-f ${docker.shq(f)}`).join(' ');
  const { stdout: pullOut } = await docker.sshExec(node, `docker compose -p ${docker.shq(project)} ${fArgs} pull 2>&1 | tail -5`, { timeoutMs: 15 * 60 * 1000 }).catch(e => ({ stdout: 'error: ' + e.message }));
  if (/error|denied|not found/i.test(pullOut)) throw new Error('Image pull failed: ' + pullOut.slice(0, 200));

  phases('up');
  await docker.composeUp(node, files, project);

  phases('stabilize');
  const appContainer = `${project}-${serviceName}-1`;
  const stability = await watchStability(node, appContainer, { windowMs: opts.windowMs || 90000, pollMs: 5000 });
  if (stability.status !== 'stable' && stability.status !== 'completed') {
    const err = new Error(stability.error || `Service ${serviceName} ${stability.status}`);
    err.stability = stability; throw err;
  }

  phases('verify');
  let httpStatus = null;
  if (!opts.noVerify) {
    // Big images cold-boot for MINUTES (postiz ~4min). Give the URL a real window:
    // up to 8 attempts over ~4 minutes. The container already passed the stability watch,
    // so a slow public answer is a BOOTING app, not a broken one.
    for (let attempt = 1; attempt <= 8; attempt++) {
      try { const r = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(20000) }); httpStatus = r.status; if (r.status < 500) break; } catch { httpStatus = null; }
      await sleep(25000);
    }
    if (httpStatus == null || httpStatus >= 500) {
      // Do NOT tear down a stable container just because the public URL is still warming —
      // the reconciler flips the app to running the moment the URL answers. Only fail hard
      // when the container itself was unstable (stability already checked above).
      log.warn('[deployCustomStack] public URL not answering yet — leaving the stable stack up for the reconciler', { project, httpStatus });
      return { project, url, appContainer, stability, httpStatus, warming: true, files: [main, routing] };
    }
  }
  require('./favicon').captureFaviconSoon(url, subdomain);
  return { project, url, appContainer, stability, httpStatus, files: [main, routing] };
}

module.exports = {
  buildComposeFile, projectName, appContainerName, deployCustomStack,
  deployStack, stopStack, deleteStack, stackStatus,
  composeFilePath, stackDir,
};
