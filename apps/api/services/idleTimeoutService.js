/**
 * Idle Timeout Service — v7
 * 
 * Stops software_sessions idle for > 8 minutes.
 * Also stops the actual ECS Fargate task (not just DB update).
 * 
 * Checks every 60 seconds.
 * A session is "idle" when last_activity_at hasn't been updated by heartbeat.
 * Since heartbeat isn't implemented yet, it uses started_at + 8 min as fallback.
 * 
 * Usage: require this file at server boot — it self-starts.
 */

const { query } = require('../config/db');
const { log } = require('../utils/logger');

const IDLE_TIMEOUT_MINUTES = 8;
const CHECK_INTERVAL_MS = 60 * 1000; // Every 60 seconds

let intervalId = null;

// ECS client for stopping tasks
let ECSClient, StopTaskCommand;
try {
  const ecs = require('@aws-sdk/client-ecs');
  ECSClient = ecs.ECSClient;
  StopTaskCommand = ecs.StopTaskCommand;
} catch (e) {
  console.warn('[IdleTimeout] @aws-sdk/client-ecs not available');
}

const ECS_CLUSTER = process.env.ECS_CLUSTER || 'genofx-cloud-os';
const ECS_REGION = process.env.ECS_REGION || 'us-east-1';

/**
 * Check all running software sessions and stop idle ones
 */
async function checkIdleSessions() {
  try {
    // Find sessions that are running and idle for > 8 minutes
    // Uses last_activity_at if available, otherwise falls back to started_at
    const result = await query(
      `UPDATE software_sessions
       SET status = 'stopped', stopped_at = NOW()
       WHERE status = 'running'
         AND COALESCE(last_activity_at, started_at, created_at) < NOW() - INTERVAL '${IDLE_TIMEOUT_MINUTES} minutes'
       RETURNING id, user_id, software_slug, task_arn`
    );

    if (result.rows.length > 0) {
      log.info(`[IdleTimeout] Stopping ${result.rows.length} idle session(s)`);
      
      // Also stop the ECS tasks
      if (ECSClient && StopTaskCommand) {
        const ecsClient = new ECSClient({ region: ECS_REGION });
        for (const session of result.rows) {
          if (session.task_arn && !session.task_arn.includes('stub-')) {
            try {
              await ecsClient.send(new StopTaskCommand({
                cluster: ECS_CLUSTER,
                task: session.task_arn,
                reason: `Idle timeout (${IDLE_TIMEOUT_MINUTES} min)`
              }));
              log.info(`[IdleTimeout] Stopped ECS task`, { 
                sessionId: session.id, 
                slug: session.software_slug,
                taskArn: session.task_arn 
              });
            } catch (ecsErr) {
              // Task might already be stopped
              log.warn(`[IdleTimeout] Failed to stop ECS task (may already be stopped)`, {
                sessionId: session.id,
                error: ecsErr.message
              });
            }
          }
        }
      }
    }
  } catch (error) {
    // Only log if it's not a "table doesn't exist" error
    if (error.message && !error.message.includes('does not exist')) {
      log.error('[IdleTimeout] Check error:', { error: error.message });
    }
  }
}

function start() {
  if (intervalId) return;
  intervalId = setInterval(checkIdleSessions, CHECK_INTERVAL_MS);
  log.info(`[IdleTimeout] Service started (checking every 60s, ${IDLE_TIMEOUT_MINUTES}min timeout, table: software_sessions)`);
}

function stop() {
  if (intervalId) {
    clearInterval(intervalId);
    intervalId = null;
    log.info('[IdleTimeout] Service stopped');
  }
}

// Auto-start
start();

module.exports = { start, stop, checkIdleSessions };
