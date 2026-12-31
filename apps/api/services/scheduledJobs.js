/**
 * Scheduled Jobs Service
 * 
 * Manages scheduled background jobs for AI Agent:
 * - Daily credit reset (allocate daily free credits)
 * - Monthly free limit reset
 * - Usage analytics aggregation
 */

const { query } = require('../config/db');
const { log } = require('../utils/logger');
const cron = require('node-cron');

let scheduledTasks = [];

/**
 * Initialize scheduled jobs
 */
async function initialize() {
  log.info('[scheduledJobs] Initializing scheduled jobs');

  // Daily credit reset at 00:00 UTC
  const dailyResetTask = cron.schedule('0 0 * * *', async () => {
    try {
      log.info('[scheduledJobs] Running daily credit reset');
      await resetDailyCredits();
      log.info('[scheduledJobs] Daily credit reset completed');
    } catch (error) {
      log.error('[scheduledJobs] Daily credit reset failed', { error: error.message });
    }
  });
  scheduledTasks.push(dailyResetTask);

  // Monthly free limit reset on 1st of month at 00:00 UTC
  const monthlyResetTask = cron.schedule('0 0 1 * *', async () => {
    try {
      log.info('[scheduledJobs] Running monthly free limit reset');
      await resetMonthlyFreeLimits();
      log.info('[scheduledJobs] Monthly free limit reset completed');
    } catch (error) {
      log.error('[scheduledJobs] Monthly free limit reset failed', { error: error.message });
    }
  });
  scheduledTasks.push(monthlyResetTask);

  // Hourly usage analytics aggregation
  const analyticsTask = cron.schedule('0 * * * *', async () => {
    try {
      log.info('[scheduledJobs] Running usage analytics aggregation');
      await aggregateUsageAnalytics();
      log.info('[scheduledJobs] Usage analytics aggregation completed');
    } catch (error) {
      log.error('[scheduledJobs] Usage analytics aggregation failed', { error: error.message });
    }
  });
  scheduledTasks.push(analyticsTask);

  // Daily builder prompts — one shared set for all users, generated at 00:05 UTC.
  const promptsTask = cron.schedule('5 0 * * *', async () => {
    try {
      log.info('[scheduledJobs] Generating daily builder prompts');
      await require('./dailyPromptsService').refreshToday();
    } catch (error) {
      log.error('[scheduledJobs] Daily prompts generation failed', { error: error.message });
    }
  });
  scheduledTasks.push(promptsTask);

  // Credit integrity — daily 02:30 UTC: every balance must equal its ledger, and no balance change may bypass credit_apply().
  const creditIntegrityTask = cron.schedule('30 2 * * *', async () => {
    try { await require('./creditReconciliation').run(); }
    catch (error) { log.error('[scheduledJobs] Credit integrity check failed', { error: error.message }); }
  });
  scheduledTasks.push(creditIntegrityTask);

  // Hosting billing — 1st of month at 00:10 UTC (after daily reset/prompts)
  const hostingBillTask = cron.schedule('10 0 1 * *', async () => {
    try {
      log.info('[scheduledJobs] Running hosting billing');
      const { runBillingForPeriod } = require('../scripts/hosting-bill-cron');
      const now = new Date();
      const lastMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      const result = await runBillingForPeriod(lastMonth);
      log.info('[scheduledJobs] Hosting billing complete', result);
    } catch (error) {
      log.error('[scheduledJobs] Hosting billing failed', { error: error.message });
    }
  });
  scheduledTasks.push(hostingBillTask);

  // Hosting fleet health check — every 5 minutes (auto-provisioning + dead node detection)
  const hostingHealthTask = cron.schedule('*/5 * * * *', async () => {
    try {
      const provisioner = require('./hostingProvisioner');
      await provisioner.healthCheckFleet();
    } catch (error) {
      // provisioner may not exist yet — silent until shipped
      if (error.code !== 'MODULE_NOT_FOUND') {
        log.error('[scheduledJobs] Fleet health check failed', { error: error.message });
      }
    }
  });
  scheduledTasks.push(hostingHealthTask);

  // Auto-sleep idle hosting apps — every 15 min (saves cost on free-tier apps)
  const hostingIdleTask = cron.schedule('*/15 * * * *', async () => {
    try {
      const { run } = require('../scripts/hosting-auto-sleep');
      await run();
    } catch (error) {
      if (error.code !== 'MODULE_NOT_FOUND') {
        log.error('[scheduledJobs] Auto-sleep check failed', { error: error.message });
      }
    }
  });
  scheduledTasks.push(hostingIdleTask);

  // Orphaned EC2 cleanup — hourly (terminates untracked genofx- instances)
  const orphanCleanupTask = cron.schedule('0 * * * *', async () => {
    try {
      const { cleanupOrphanedInstances } = require('./hostingProvisioner');
      await cleanupOrphanedInstances();
    } catch (error) {
      if (error.code !== 'MODULE_NOT_FOUND') {
        log.error('[scheduledJobs] Orphan cleanup failed', { error: error.message });
      }
    }
  });
  scheduledTasks.push(orphanCleanupTask);

  // Node utilization analysis — hourly (logs only during early stage)
  const utilizationTask = cron.schedule('0 * * * *', async () => {
    try {
      const { analyzeNodeUtilization } = require('./hostingProvisioner');
      await analyzeNodeUtilization();
    } catch (error) {
      if (error.code !== 'MODULE_NOT_FOUND') {
        log.error('[scheduledJobs] Utilization analysis failed', { error: error.message });
      }
    }
  });
  scheduledTasks.push(utilizationTask);

  // Cost optimization sweep — hourly (terminates failed nodes, logs idle ones)
  const costSweepTask = cron.schedule('0 * * * *', async () => {
    try {
      const { costOptimizationSweep } = require('./hostingProvisioner');
      await costOptimizationSweep();
    } catch (error) {
      if (error.code !== 'MODULE_NOT_FOUND') {
        log.error('[scheduledJobs] Cost sweep failed', { error: error.message });
      }
    }
  });
  scheduledTasks.push(costSweepTask);

  // Metrics collection — every 60 seconds, poll Coolify for container/node stats
  const metricsTask = cron.schedule('* * * * *', async () => {
    try {
      const { collectAll } = require('../services/monitorService');
      await collectAll();
    } catch (error) {
      if (error.code !== 'MODULE_NOT_FOUND') {
        log.error('[scheduledJobs] Metrics collection failed', { error: error.message });
      }
    }
  });
  scheduledTasks.push(metricsTask);

  // Alert evaluation — every 60 seconds, check alert rules against collected metrics
  const alertTask = cron.schedule('* * * * *', async () => {
    try {
      const { evaluateAlerts } = require('../services/monitorService');
      await evaluateAlerts();
    } catch (error) {
      if (error.code !== 'MODULE_NOT_FOUND') {
        log.error('[scheduledJobs] Alert evaluation failed', { error: error.message });
      }
    }
  });
  scheduledTasks.push(alertTask);

  log.info('[scheduledJobs] Scheduled jobs initialized', { taskCount: scheduledTasks.length });
}

/**
 * Reset daily credits for all users
 * Allocates 1000 free credits per user per day
 */
async function resetDailyCredits() {
  try {
    const today = new Date().toISOString().split('T')[0];
    
    // Get all active users
    const usersResult = await query(
      `SELECT DISTINCT user_id, workspace_id FROM user_credits WHERE date < $1`,
      [today]
    );

    const users = usersResult.rows;
    log.info('[scheduledJobs] Resetting daily credits', { userCount: users.length });

    // Insert new daily credit record for each user
    for (const { user_id, workspace_id } of users) {
      try {
        await query(
          `INSERT INTO user_credits (user_id, workspace_id, date, credits_allocated, credits_remaining)
           VALUES ($1, $2, $3, 1000, 1000)
           ON CONFLICT (user_id, workspace_id, date) DO NOTHING`,
          [user_id, workspace_id, today]
        );
      } catch (error) {
        log.warn('[scheduledJobs] Failed to reset credits for user', {
          userId: user_id,
          workspaceId: workspace_id,
          error: error.message,
        });
      }
    }

    log.info('[scheduledJobs] Daily credits reset completed', { usersProcessed: users.length });
  } catch (error) {
    log.error('[scheduledJobs] Error resetting daily credits', { error: error.message });
    throw error;
  }
}

/**
 * Reset monthly free limits for all models
 * Resets request counts for GPT-4, Claude, and Llama
 */
async function resetMonthlyFreeLimits() {
  try {
    const models = ['gpt-4', 'claude', 'llama'];
    
    // Get all users with AI usage
    const usersResult = await query(
      `SELECT DISTINCT user_id, workspace_id FROM ai_usage_logs`
    );

    const users = usersResult.rows;
    log.info('[scheduledJobs] Resetting monthly free limits', { userCount: users.length });

    // Reset usage for each user and model
    for (const { user_id, workspace_id } of users) {
      for (const model of models) {
        try {
          // Reset usage logs for this month
          const monthStart = new Date();
          monthStart.setDate(1);
          monthStart.setHours(0, 0, 0, 0);

          await query(
            `DELETE FROM ai_usage_logs
             WHERE user_id = $1 AND workspace_id = $2 AND model_tier = $3 AND created_at < $4`,
            [user_id, workspace_id, model, monthStart]
          );
        } catch (error) {
          log.warn('[scheduledJobs] Failed to reset free limits for user', {
            userId: user_id,
            workspaceId: workspace_id,
            model,
            error: error.message,
          });
        }
      }
    }

    log.info('[scheduledJobs] Monthly free limits reset completed', { usersProcessed: users.length });
  } catch (error) {
    log.error('[scheduledJobs] Error resetting monthly free limits', { error: error.message });
    throw error;
  }
}

/**
 * Aggregate usage analytics
 * Summarizes hourly usage data for reporting
 */
async function aggregateUsageAnalytics() {
  try {
    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);

    // Aggregate usage by model and workspace
    const result = await query(
      `SELECT 
        workspace_id,
        model_tier,
        COUNT(*) as request_count,
        SUM(credits_used) as total_credits_used,
        AVG(response_time_ms) as avg_response_time,
        SUM(CASE WHEN success = true THEN 1 ELSE 0 END) as successful_requests,
        SUM(CASE WHEN success = false THEN 1 ELSE 0 END) as failed_requests
       FROM ai_usage_logs
       WHERE created_at >= $1
       GROUP BY workspace_id, model_tier`,
      [oneHourAgo]
    );

    log.info('[scheduledJobs] Usage analytics aggregated', {
      recordCount: result.rows.length,
      timeRange: `${oneHourAgo.toISOString()} to now`,
    });

    // Log summary
    for (const row of result.rows) {
      log.info('[scheduledJobs] Usage summary', {
        workspaceId: row.workspace_id,
        model: row.model_tier,
        requests: row.request_count,
        creditsUsed: row.total_credits_used,
        avgResponseTime: row.avg_response_time,
        successRate: `${((row.successful_requests / row.request_count) * 100).toFixed(2)}%`,
      });
    }
  } catch (error) {
    log.error('[scheduledJobs] Error aggregating usage analytics', { error: error.message });
    throw error;
  }
}

/**
 * Shutdown all scheduled tasks
 */
function shutdown() {
  log.info('[scheduledJobs] Shutting down scheduled tasks');
  for (const task of scheduledTasks) {
    task.stop();
  }
  scheduledTasks = [];
  log.info('[scheduledJobs] Scheduled tasks stopped');
}

module.exports = {
  initialize,
  shutdown,
  resetDailyCredits,
  resetMonthlyFreeLimits,
  aggregateUsageAnalytics,
};
