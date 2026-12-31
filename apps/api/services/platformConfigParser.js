/**
 * Platform Config Parser — translates docker-compose.yml, render.yaml, genofx.yaml
 * into GenofX service specs for Coolify deployment.
 *
 * Strategy: docker-compose.yml is the lingua franca. We parse it and map
 * services to our infrastructure (Coolify apps + containers).
 */

const YAML = require('yaml');

/**
 * Parse docker-compose.yml content and return GenofX service spec.
 */
function parseDockerCompose(content) {
  const parsed = YAML.parse(content);
  const services = parsed.services || {};
  const volumes = parsed.volumes || {};

  const spec = { services: [], databases: [], redis: [], workers: [], storage: [] };

  // Identify primary web service (first with ports mapping)
  let primary = null;
  const serviceNames = Object.keys(services);

  for (const name of serviceNames) {
    const svc = services[name];
    const image = svc.image || '';
    const ports = svc.ports || [];

    // PostgreSQL database service
    if (image.match(/^postgres/)) {
      spec.databases.push({
        name,
        type: 'postgresql',
        version: image.replace(/^postgres:/, '') || '16',
        databaseName: svc.environment?.POSTGRES_DB || name,
        user: svc.environment?.POSTGRES_USER || name,
        volumes: Object.keys(svc.volumes || {}),
      });
      continue;
    }

    // Redis service
    if (image.match(/^redis/)) {
      spec.redis.push({
        name,
        version: image.replace(/^redis:/, '') || '7',
        volumes: Object.keys(svc.volumes || {}),
      });
      continue;
    }

    // MySQL / MariaDB
    if (image.match(/^mysql/) || image.match(/^mariadb/)) {
      spec.databases.push({
        name,
        type: 'mysql',
        version: image.replace(/^mysql:/, '').replace(/^mariadb:/, '') || '8',
        databaseName: svc.environment?.MYSQL_DATABASE || name,
        user: svc.environment?.MYSQL_USER || name,
      });
      continue;
    }

    // MongoDB
    if (image.match(/^mongo/)) {
      spec.databases.push({
        name,
        type: 'mongodb',
        version: image.replace(/^mongo:/, '') || '7',
        databaseName: svc.environment?.MONGO_INITDB_DATABASE || name,
      });
      continue;
    }

    // Meilisearch
    if (image.match(/^getmeili/)) {
      spec.services.push({
        name,
        type: 'meilisearch',
        image,
        ram: 256,
      });
      continue;
    }

    // Background worker (no ports, has build image)
    if (!ports.length && (svc.build || svc.image)) {
      spec.workers.push({
        name,
        build: svc.build,
        image: svc.image,
        command: svc.command,
        env: normalizeEnv(svc.environment),
        depends_on: svc.depends_on || [],
        ram: 256,
      });
      continue;
    }

    // Primary web service (has ports mapping)
    if (ports.length && !primary) {
      primary = {
        name,
        build: svc.build,
        image: svc.image,
        command: svc.command,
        env: normalizeEnv(svc.environment),
        depends_on: svc.depends_on || [],
        ports: ports.map(p => typeof p === 'string' ? p.split(':').pop() : p),
        ram: 512,
      };
      continue;
    }

    // Catch-all: extra service with ports (edge case)
    spec.services.push({
      name,
      build: svc.build,
      image: svc.image,
      command: svc.command,
      env: normalizeEnv(svc.environment),
      ram: 256,
    });
  }

  if (primary) spec.services.unshift(primary);

  // Map volumes to storage spec
  for (const [volName, volDef] of Object.entries(volumes)) {
    spec.storage.push({
      name: volName,
      sizeGB: volDef?.driver_opts?.size ? parseInt(volDef.driver_opts.size) : 2,
    });
  }

  return spec;
}

/**
 * Parse render.yaml content
 */
function parseRenderYaml(content) {
  const parsed = YAML.parse(content);
  const spec = { services: [], databases: [], redis: [], workers: [], storage: [] };

  // Databases
  for (const db of (parsed.databases || [])) {
    spec.databases.push({
      name: db.name,
      type: db.databaseName ? 'postgresql' : 'unknown',
      databaseName: db.databaseName,
      user: db.user,
      plan: db.plan,
    });
  }

  // Redis (render calls them "services" with type redis)
  for (const svc of (parsed.services || [])) {
    if (svc.type === 'redis') {
      spec.redis.push({ name: svc.name });
      continue;
    }

    // Web/worker services
    const env = {};
    for (const ev of (svc.envVars || [])) {
      if (ev.fromDatabase) {
        env[ev.key] = `\${database.${ev.fromDatabase.name}.connectionString}`;
      } else if (ev.fromService) {
        env[ev.key] = `\${service.${ev.fromService.name}.connectionString}`;
      } else {
        env[ev.key] = ev.value;
      }
    }

    const serviceSpec = {
      name: svc.name,
      env,
      ram: 256,   // one limit for every account: more RAM is charged per 256 MB block
    };

    if (svc.type === 'web' || svc.type === 'pserv') {
      spec.services.push(serviceSpec);
    } else if (svc.type === 'worker') {
      spec.workers.push({ ...serviceSpec, command: svc.startCommand });
    }

    // Disks
    if (svc.disk) {
      spec.storage.push({
        name: svc.disk.name,
        mountPath: svc.disk.mountPath,
        sizeGB: svc.disk.sizeGB || 2,
      });
    }
  }

  return spec;
}

/**
 * Parse genofx.yaml (our native format)
 */
function parseGenofxYaml(content) {
  const parsed = YAML.parse(content);
  const spec = { services: [], databases: [], redis: [], workers: [], storage: [] };

  for (const [name, svc] of Object.entries(parsed.services || {})) {
    const s = {
      name,
      build: svc.build,
      image: svc.image,
      command: svc.command,
      env: normalizeEnv(svc.env),
      ram: svc.resources?.ram || 512,
      depends_on: svc.depends_on,
    };
    spec.services.push(s);
  }

  for (const [name, res] of Object.entries(parsed.resources || {})) {
    if (res.type === 'postgresql' || res.type === 'mysql' || res.type === 'mongodb') {
      spec.databases.push({ name, ...res });
    } else if (res.type === 'redis') {
      spec.redis.push({ name, ...res });
    } else if (res.type === 'storage') {
      spec.storage.push({ name, ...res });
    }
  }

  return spec;
}

/**
 * Auto-detect config format from filename
 */
function detectAndParse(filename, content) {
  if (filename.match(/docker-compose/)) return parseDockerCompose(content);
  if (filename.match(/render\.ya?ml/)) return parseRenderYaml(content);
  if (filename.match(/genofx\.ya?ml/)) return parseGenofxYaml(content);
  if (content.includes('services:') && content.includes('ports:')) return parseDockerCompose(content);
  return parseGenofxYaml(content);
}

function normalizeEnv(env) {
  if (!env) return {};
  if (Array.isArray(env)) {
    const out = {};
    for (const item of env) {
      if (typeof item === 'string' && item.includes('=')) {
        const [k, ...v] = item.split('=');
        out[k] = v.join('=');
      }
    }
    return out;
  }
  return env;
}

function generateEnvFromSpec(spec, appId) {
  const env = {};

  // Databases
  for (const db of spec.databases) {
    const host = `${db.name}-${appId}`;
    if (db.type === 'postgresql') {
      env[`${db.name.toUpperCase()}_URL`] = `postgresql://${db.user}:${db.name}@${host}:5432/${db.databaseName}`;
      env[`${db.name.toUpperCase()}_HOST`] = host;
      env[`${db.name.toUpperCase()}_PORT`] = '5432';
    } else {
      env[`${db.name.toUpperCase()}_URL`] = `${db.type}://${host}:5432/${db.databaseName}`;
    }
  }

  // Redis
  for (const r of spec.redis) {
    const host = `${r.name}-${appId}`;
    env[`${r.name.toUpperCase()}_URL`] = `redis://${host}:6379`;
    env[`${r.name.toUpperCase()}_HOST`] = host;
    env[`${r.name.toUpperCase()}_PORT`] = '6379';
  }

  return env;
}

module.exports = {
  parseDockerCompose,
  parseRenderYaml,
  parseGenofxYaml,
  detectAndParse,
  normalizeEnv,
  generateEnvFromSpec,
};
