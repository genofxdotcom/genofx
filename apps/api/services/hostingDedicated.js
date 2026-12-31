/**
 * Dedicated plans: an app gets a whole node for itself (no other app is placed on it).
 *
 * startDedicated: launch a node of the plan's size in the region, reserve it for this app (dedicated_app_id),
 * wait until its proxy runs, then deploy the Docker image onto it. The app's plan is recorded, so metering bills
 * the plan price per hour. Removing the app frees the node; the empty-node sweep terminates it.
 */
const crypto = require('crypto');
const db = require('../config/db');
const { log } = require('../utils/logger');

const schema = db.query(`
  ALTER TABLE hosting_nodes ADD COLUMN IF NOT EXISTS dedicated_app_id UUID;
  ALTER TABLE hosting_apps ADD COLUMN IF NOT EXISTS plan TEXT;
`).catch((e) => log.error('[dedicated] schema not ready', { error: e.message }));

async function startDedicated({ userId, slug, name, plan, region, dockerImage, dockerTag, port, envVars }) {
  await schema;
  const { launchRegionNode, awaitReady } = require('./hostingRegionNodes');
  const hosting = require('./hostingService');
  const reservation = crypto.randomUUID();
  const node = await launchRegionNode(region, plan.pool, { reservation });
  log.info('[dedicated] node starting', { slug, plan: plan.id, region, node: node.name });

  (async () => {
    const ready = await awaitReady(node);
    if (!ready) { log.error('[dedicated] node not ready', { slug, node: node.name }); return; }
    const { app } = await hosting.deployFromTemplate({
      userId, subdomain: slug, dockerImage, dockerTag: dockerTag || 'latest', framework: 'docker',
      envVars: envVars || {}, name: name || slug, ramLimit: plan.ram_mb, port, background: true, nodeRow: node,
    });
    await db.query(`UPDATE hosting_nodes SET dedicated_app_id=$2 WHERE id=$1`, [node.id, app.id]);
    await db.query(`UPDATE hosting_apps SET plan=$2 WHERE id=$1`, [app.id, plan.id]);
    log.info('[dedicated] app deployed on its node', { slug, plan: plan.id, appId: app.id });
  })().catch((e) => log.error('[dedicated] deploy failed', { slug, error: e.message }));

  return { node_id: node.id, plan: plan.id };
}

module.exports = { startDedicated };
