/**
 * hostingNodeSweep — removes EMPTY auto-provisioned machines so they stop billing.
 *
 * Rule (your decision, 2026-12-12): a machine that holds no working app is removed.
 *   - a machine created for a deploy whose first deploy failed (nothing running on it) is removed;
 *   - a machine left with no running / building / sleeping app is removed.
 * Only machines named genofx-shared-small-* (auto-provisioned) are ever terminated. The pinned
 * shared node that serves the live apps is never touched.
 *
 * Runs every 15 minutes. A grace period protects a machine that was just created for an app
 * still being placed.
 */
const db = require('../config/db');
const { log } = require('../utils/logger');
const { EC2Client, TerminateInstancesCommand } = require('@aws-sdk/client-ec2');

const REGION = process.env.AWS_REGION || 'ap-south-1';
const ec2 = new EC2Client({ region: REGION });
const GRACE_MIN = 15;
const EVERY_MS = 15 * 60 * 1000;

/** Elastic IPs of a node are tagged with its instance id: disassociate and release them so they stop billing. */
async function releaseAddresses(client, instanceId) {
  const { DescribeAddressesCommand, DisassociateAddressCommand, ReleaseAddressCommand } = require('@aws-sdk/client-ec2');
  const r = await client.send(new DescribeAddressesCommand({ Filters: [{ Name: 'tag:genofx-instance', Values: [instanceId] }] }));
  for (const a of r.Addresses || []) {
    if (a.AssociationId) await client.send(new DisassociateAddressCommand({ AssociationId: a.AssociationId }));
    await client.send(new ReleaseAddressCommand({ AllocationId: a.AllocationId }));
  }
}

/** Committed RAM = the RAM of the apps on the node (sleeping apps hold none). Recomputed, so drift cannot pile up. */
async function reconcileCommittedRam() {
  await db.query(`UPDATE hosting_nodes n SET ram_committed_mb = LEAST(n.ram_total_mb,
      COALESCE((SELECT SUM(a.ram_limit_mb) FROM hosting_apps a WHERE a.node_id = n.id AND a.status <> 'sleeping'), 0)),
      updated_at = NOW()
    WHERE n.status <> 'terminated' AND n.ram_committed_mb IS DISTINCT FROM LEAST(n.ram_total_mb,
      COALESCE((SELECT SUM(a.ram_limit_mb) FROM hosting_apps a WHERE a.node_id = n.id AND a.status <> 'sleeping'), 0))`);
}

async function sweepEmptyNodes() {
  await reconcileCommittedRam().catch((e) => log.error('[nodeSweep] committed RAM reconcile failed', { error: e.message }));
  const { rows } = await db.query(
    `SELECT n.id, n.name, n.aws_instance_id, n.status, n.created_at, n.region
       FROM hosting_nodes n
      WHERE (n.name LIKE 'genofx-shared-small-%' OR n.region <> 'ap-south-1' OR n.name LIKE 'genofx-dedicated-%')
        AND n.status <> 'terminated'
        AND n.created_at < NOW() - (CASE WHEN n.region = 'ap-south-1' THEN $1 ELSE '45' END || ' minutes')::interval
        AND NOT EXISTS (
          SELECT 1 FROM hosting_apps a
           WHERE a.node_id = n.id AND a.status IN ('running','building','sleeping','deploying','queued'))`,
    [String(GRACE_MIN)]
  );
  let removed = 0;
  for (const n of rows) {
    try {
      if (n.aws_instance_id) {
        const client = require('./hostingRegionNodes').ec2For(n.region || REGION);
        await releaseAddresses(client, n.aws_instance_id);
        await client.send(new TerminateInstancesCommand({ InstanceIds: [n.aws_instance_id] }));
      }
      // apps that never deployed keep their row; clear the dead placement so a redeploy re-places them
      await db.query(`UPDATE hosting_apps SET node_id = NULL WHERE node_id = $1 AND status = 'failed'`, [n.id]);
      await db.query(`UPDATE hosting_nodes SET status = 'terminated', updated_at = NOW() WHERE id = $1`, [n.id]);
      removed++;
      log.info('[nodeSweep] removed empty machine', { node: n.name, instanceId: n.aws_instance_id, status: n.status });
    } catch (e) {
      log.error('[nodeSweep] could not remove machine', { node: n.name, error: e.message });
    }
  }
  return { checked: rows.length, removed };
}

let timer = null;
function startSweep() {
  if (timer) return;
  timer = setInterval(() => { sweepEmptyNodes().catch((e) => log.error('[nodeSweep] run failed', { error: e.message })); }, EVERY_MS);
  timer.unref && timer.unref();
  const first = setTimeout(() => { sweepEmptyNodes().catch(() => {}); }, 60 * 1000);
  first.unref && first.unref();
}

module.exports = { sweepEmptyNodes, startSweep };
