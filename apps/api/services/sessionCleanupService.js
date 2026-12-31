/**
 * Session Cleanup Service
 * 
 * Runs periodically to stop orphaned ECS tasks that have been idle too long.
 * Checks both Cloud OS software_sessions and marketplace user_app_deployments.
 * 
 * Called by: cron job in server.js (every 5 minutes)
 */

const { ECSClient, StopTaskCommand } = require('@aws-sdk/client-ecs');
const db = require('../config/db');
const { log } = require('../utils/logger');

const AWS_REGION = process.env.AWS_REGION || 'us-east-1';
const ECS_CLUSTER = process.env.ECS_CLUSTER || 'genofx-cloud-os';
const IDLE_TIMEOUT_MINUTES = 8; // Stop sessions idle for 8+ min (matches plan limits)

const ecsClient = new ECSClient({ region: AWS_REGION });

/**
 * Clean up orphaned Cloud OS sessions
 */
async function cleanupSoftwareSessions() {
  try {
    // Find running sessions older than IDLE_TIMEOUT_MINUTES with no recent activity
    const result = await db.query(
      `SELECT id, task_arn, user_id, software_slug, started_at
       FROM software_sessions
       WHERE status IN ('running', 'launching')
         AND started_at < NOW() - INTERVAL '${IDLE_TIMEOUT_MINUTES} minutes'
         AND (last_activity_at IS NULL OR last_activity_at < NOW() - INTERVAL '${IDLE_TIMEOUT_MINUTES} minutes')
       LIMIT 20`
    );

    for (const session of result.rows) {
      try {
        if (session.task_arn) {
          await ecsClient.send(new StopTaskCommand({
            cluster: ECS_CLUSTER,
            task: session.task_arn,
            reason: 'Idle timeout - auto cleanup',
          }));
        }
        await db.query(
          `UPDATE software_sessions SET status = 'stopped', stopped_at = NOW() WHERE id = $1`,
          [session.id]
        );
        log.info('[Cleanup] Stopped idle Cloud OS session', { sessionId: session.id, userId: session.user_id, slug: session.software_slug });
      } catch (err) {
        log.warn('[Cleanup] Failed to stop session', { sessionId: session.id, error: err.message });
      }
    }

    return result.rows.length;
  } catch (error) {
    log.error('[Cleanup] Software sessions cleanup error', { error: error.message });
    return 0;
  }
}

/**
 * Clean up orphaned marketplace deployments
 */
async function cleanupMarketplaceDeployments() {
  try {
    const result = await db.query(
      `SELECT id, task_arn, user_id
       FROM user_app_deployments
       WHERE status = 'running'
         AND started_at < NOW() - INTERVAL '${IDLE_TIMEOUT_MINUTES} minutes'
       LIMIT 20`
    );

    for (const dep of result.rows) {
      try {
        if (dep.task_arn && dep.task_arn.startsWith('arn:')) {
          await ecsClient.send(new StopTaskCommand({
            cluster: ECS_CLUSTER,
            task: dep.task_arn,
            reason: 'Idle timeout - auto cleanup',
          }));
        }
        await db.query(
          `UPDATE user_app_deployments SET status = 'stopped', stopped_at = NOW() WHERE id = $1`,
          [dep.id]
        );
        log.info('[Cleanup] Stopped idle marketplace deployment', { deploymentId: dep.id, userId: dep.user_id });
      } catch (err) {
        log.warn('[Cleanup] Failed to stop deployment', { deploymentId: dep.id, error: err.message });
      }
    }

    return result.rows.length;
  } catch (error) {
    log.error('[Cleanup] Marketplace deployments cleanup error', { error: error.message });
    return 0;
  }
}

/**
 * Mark stuck "launching" sessions as failed after 8 minutes AND stop their ECS tasks
 */
async function cleanupStuckSessions() {
  try {
    // Find stuck launching sessions with task ARNs
    const result = await db.query(
      `SELECT id, task_arn FROM software_sessions
       WHERE status = 'launching' AND started_at < NOW() - INTERVAL '8 minutes'
       LIMIT 20`
    );

    for (const session of result.rows) {
      // Stop the ECS task if it exists
      if (session.task_arn && !session.task_arn.includes('stub-')) {
        try {
          await ecsClient.send(new StopTaskCommand({
            cluster: ECS_CLUSTER,
            task: session.task_arn,
            reason: 'Launch timeout - task never reached RUNNING',
          }));
        } catch (err) {
          log.warn('[Cleanup] Failed to stop stuck task', { sessionId: session.id, error: err.message });
        }
      }
      // Mark as failed in DB
      await db.query(
        `UPDATE software_sessions SET status = 'failed', error = 'Launch timeout', stopped_at = NOW() WHERE id = $1`,
        [session.id]
      );
      log.info('[Cleanup] Stopped stuck launching session', { sessionId: session.id });
    }

    // Also handle marketplace deployments
    const result2 = await db.query(
      `UPDATE user_app_deployments SET status = 'failed'
       WHERE status = 'launching' AND started_at < NOW() - INTERVAL '8 minutes'
       RETURNING id`
    );
    return (result.rows.length || 0) + (result2.rows.length || 0);
  } catch (error) {
    log.error('[Cleanup] Stuck sessions cleanup error', { error: error.message });
    return 0;
  }
}

/**
 * Main cleanup function — call from cron
 */
async function runCleanup() {
  const softwareStopped = await cleanupSoftwareSessions();
  const marketplaceStopped = await cleanupMarketplaceDeployments();
  const stuckFixed = await cleanupStuckSessions();

  if (softwareStopped + marketplaceStopped + stuckFixed > 0) {
    log.info('[Cleanup] Cycle complete', { softwareStopped, marketplaceStopped, stuckFixed });
  }
}

module.exports = { runCleanup };
