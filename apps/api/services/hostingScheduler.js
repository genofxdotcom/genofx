/**
 * Hosting Scheduler v2 — pool-aware bin packing.
 *
 * Picks the fullest ACTIVE node in the appropriate pool that still fits.
 * Falls back to provisioning a new node if none has capacity.
 * Tracks ram_committed_mb on create/delete/sleep.
 */
const db = require('../config/db');
const { log } = require('../utils/logger');

/**
 * Pick a node using pool-aware best-fit.
 * @param {number} ramNeededMb - RAM needed for the app
 * @param {string} [preferredPool] - Override pool selection
 * @returns {node|null} Selected node or triggers provisioning
 */
async function pickNode(ramNeededMb, preferredPool, region) {
  // A chosen region places only in that region (never a fallback elsewhere). No region = automatic.
  // Determine pool if not specified
  let poolName = preferredPool;
  if (!poolName) {
    if (ramNeededMb <= 512) poolName = 'shared-small';
    else if (ramNeededMb <= 2048) poolName = 'shared-medium';
    else if (ramNeededMb <= 4096) poolName = 'shared-large';
    else poolName = 'dedicated-xl';
  }

  // 1. Try the exact pool first — fullest-fit
  const exact = region ? `WHERE n.status='active' AND n.dedicated_app_id IS NULL AND p.name = $1 AND (n.ram_total_mb - n.ram_committed_mb) >= $2 AND n.region = $3` : `WHERE n.status='active' AND n.dedicated_app_id IS NULL AND p.name = $1 AND (n.ram_total_mb - n.ram_committed_mb) >= $2`;
  const r = await db.query(
    `SELECT n.*, p.name as pool_name
     FROM hosting_nodes n
     JOIN hosting_node_pools p ON n.pool_id = p.id
     ${exact}
     ORDER BY n.ram_committed_mb DESC
     LIMIT 1`,
    region ? [poolName, ramNeededMb, region] : [poolName, ramNeededMb]
  );
  if (r.rows[0]) return r.rows[0];
  if (region) {
    // a region with no node with capacity: say so (the caller reports it); no auto-provisioning elsewhere
    const any = await db.query(`SELECT 1 FROM hosting_nodes n WHERE n.status='active' AND n.dedicated_app_id IS NULL AND n.region=$1 AND (n.ram_total_mb - n.ram_committed_mb) >= $2 LIMIT 1`, [region, ramNeededMb]);
    if (any.rows[0]) { const again = await db.query(`SELECT n.*, p.name as pool_name FROM hosting_nodes n JOIN hosting_node_pools p ON n.pool_id = p.id WHERE n.status='active' AND n.dedicated_app_id IS NULL AND n.region=$1 AND (n.ram_total_mb - n.ram_committed_mb) >= $2 ORDER BY n.ram_committed_mb DESC LIMIT 1`, [region, ramNeededMb]); return again.rows[0] || null; }
    // no room in this region: start a node there in the background (never elsewhere)
    const { ensureRegionNode } = require('./hostingRegionNodes');
    await ensureRegionNode(region, poolName).catch((e) => log.error('[scheduler] region start failed', { region, error: e.message }));
    return null;
  }

  // 2. Fallback to any shared pool with capacity (small apps can pack anywhere)
  const sharedFallback = await db.query(
    `SELECT n.*, p.name as pool_name
     FROM hosting_nodes n
     JOIN hosting_node_pools p ON n.pool_id = p.id
     WHERE n.status='active' AND n.dedicated_app_id IS NULL
       AND p.name LIKE 'shared-%'
       AND (n.ram_total_mb - n.ram_committed_mb) >= $1
     ORDER BY n.ram_committed_mb DESC
     LIMIT 1`,
    [ramNeededMb]
  );
  if (sharedFallback.rows[0]) {
    log.info('[scheduler] Pool fallback', { requested: poolName, chosen: sharedFallback.rows[0].pool_name, nodeId: sharedFallback.rows[0].id });
    return sharedFallback.rows[0];
  }

  // 3. No capacity — trigger async provisioning, but NEVER return an unready node.
  //    Returning a provisioning node causes deploy failures (Coolify not installed yet).
  try {
    const { provisionNode } = require('./hostingProvisioner');
    const provisioned = await provisionNode(poolName);
    log.info('[scheduler] Auto-provisioned node (background init)', { pool: poolName, nodeId: provisioned.nodeId });
    // Node is provisioning; deploy endpoint will return 503 capacity message.
    // A background worker (or provisioner callback) will mark it active once Coolify is ready.
  } catch (e) {
    log.error('[scheduler] Auto-provision failed', { pool: poolName, error: e.message });
  }
  return null;
}

async function commitRam(nodeId, mb) {
  await db.query(
    `UPDATE hosting_nodes SET ram_committed_mb = LEAST(ram_total_mb, ram_committed_mb + $2), updated_at=NOW() WHERE id=$1`,
    [nodeId, mb]
  );
  await db.query(
    `UPDATE hosting_nodes SET status='full' WHERE id=$1 AND status='active' AND (ram_total_mb - ram_committed_mb) < 256`,
    [nodeId]
  );
}

async function releaseRam(nodeId, mb) {
  await db.query(
    `UPDATE hosting_nodes SET ram_committed_mb = GREATEST(0, ram_committed_mb - $2),
       status = CASE WHEN status='full' THEN 'active' ELSE status END, updated_at=NOW()
     WHERE id=$1`,
    [nodeId, mb]
  );
}

/**
 * Drain node for termination (move all apps to other nodes).
 */
async function drainNode(nodeId) {
  const { rows: apps } = await db.query(
    "SELECT id, user_id, name, ram_limit_mb FROM hosting_apps WHERE node_id=$1 AND status='running'",
    [nodeId]
  );

  let migrated = 0, failed = 0;
  for (const app of apps) {
    try {
      const newNode = await pickNode(app.ram_limit_mb);
      if (!newNode) { failed++; continue; }

      await db.query(
        `UPDATE hosting_apps SET node_id=$2, status='migrating', updated_at=NOW() WHERE id=$1`,
        [app.id, newNode.id]
      );
      await commitRam(newNode.id, app.ram_limit_mb);
      await releaseRam(nodeId, app.ram_limit_mb);
      migrated++;

      // TODO: Trigger Coolify redeploy on new node (non-trivial — needs app spec + source)
      // For now, just update DB. Next deploy will land on new node.
    } catch (e) {
      log.error('[scheduler] Migration failed', { app: app.id, error: e.message });
      failed++;
    }
  }

  await db.query("UPDATE hosting_nodes SET status='draining', updated_at=NOW() WHERE id=$1", [nodeId]);
  log.info('[scheduler] Node drained', { nodeId, migrated, failed });
  return { migrated, failed };
}

module.exports = { pickNode, commitRam, releaseRam, drainNode };
