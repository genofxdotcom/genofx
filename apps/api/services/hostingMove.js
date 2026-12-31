/**
 * Move a hosted app to another node (same region) when its node has no room for a bigger RAM size.
 *
 * Order: point the app's address at the new node, move the app row and commit RAM there, redeploy on the new
 * node (git apps build again from source), then remove the old containers and release the old node's RAM.
 * The old container keeps serving until DNS changes. Compose apps are not moved (refused by the route).
 */
const db = require('../config/db');
const { log } = require('../utils/logger');
const dns = require('./hostingDns');
const docker = require('./hosting/dockerAdapter');
const scheduler = require('./hostingScheduler');

/**
 * @param {object} p
 * @param {object} p.app        app row (slug, coolify_app_uuid, node_id, ram_limit_mb)
 * @param {object} p.toNode     hosting_nodes row with room for newRam (same region)
 * @param {number} p.newRam     new RAM limit in MB
 * @param {string[]} p.sets     SQL SET fragments already built by the settings route (params in p.vals)
 * @param {any[]} p.vals        params for p.sets, vals[0] is the app id
 */
async function moveApp({ app, toNode, newRam, sets, vals }) {
  const { rows } = await db.query('SELECT * FROM hosting_nodes WHERE id=$1', [app.node_id]);
  const fromNode = rows[0];
  const oldRam = app.ram_limit_mb;

  // 1. the address follows the app
  const ip = await docker.resolveNodeIp(toNode.aws_instance_id, toNode.region);
  await dns.upsertAppRecord(app.slug, ip);

  // 2. the app row moves; RAM is committed on the new node
  vals.push(toNode.id); sets.push(`node_id=$${vals.length}`);
  await db.query(
    `UPDATE hosting_apps SET ${sets.join(', ')}, status='building', health=NULL, last_error=NULL, last_deploy_at=NOW(), status_checked_at=NULL, updated_at=NOW() WHERE id=$1`,
    vals
  );
  await db.query(`INSERT INTO hosting_deployments (app_id, status, phase, trigger) VALUES ($1,'building','Initializing','move')`, [app.id]).catch(() => {});
  await scheduler.commitRam(toNode.id, newRam);
  log.info('[hosting] app moved to node', { slug: app.slug, from: fromNode && fromNode.name, to: toNode.name, ramMb: newRam });

  // 3. redeploy on the new node, then free the old one
  try {
    await require('./hostingService').deployApp(toNode, app.coolify_app_uuid, { rebuild: true, trigger: 'move' });
  } catch (e) {
    log.error('[hosting] move redeploy failed', { slug: app.slug, error: e.message });
    return;
  }
  if (fromNode && fromNode.id !== toNode.id) {
    try {
      await docker.sshExec(fromNode, `docker ps -a --format '{{.Names}}' | grep -E '^gx-${app.slug}(-prev-[0-9]+)?$' | xargs -r docker rm -f`, { timeoutMs: 120000 });
    } catch (e) { log.warn('[hosting] old containers not removed', { slug: app.slug, error: e.message }); }
    await scheduler.releaseRam(fromNode.id, oldRam).catch(() => {});
  }
}

module.exports = { moveApp };
