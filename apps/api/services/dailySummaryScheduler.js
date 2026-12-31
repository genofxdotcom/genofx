/**
 * Daily Summary Scheduler
 * 
 * Runs at a configured time (default 23:00 UTC) to generate
 * an AI-powered daily summary of inbox and chat activity.
 * Stores result in daily_summaries table.
 */

const cron = require('node-cron');
const db = require('../config/db');
const aiAgentService = require('./aiAgentService');
const { log } = require('../utils/logger');

const SUMMARY_TIME = process.env.AI_SUMMARY_TIME || '0 23 * * *'; // 23:00 UTC daily

class DailySummaryScheduler {
  constructor() {
    this.job = null;
  }

  /**
   * Start the daily summary cron job
   */
  start() {
    if (!cron.validate(SUMMARY_TIME)) {
      log.error('Invalid AI_SUMMARY_TIME cron expression', { expression: SUMMARY_TIME });
      return;
    }

    this.job = cron.schedule(SUMMARY_TIME, async () => {
      await this.generateAndStoreSummary();
    }, {
      timezone: 'UTC',
    });

    log.info('Daily summary scheduler started', { schedule: SUMMARY_TIME });
  }

  /**
   * Stop the cron job
   */
  stop() {
    if (this.job) {
      this.job.stop();
      this.job = null;
      log.info('Daily summary scheduler stopped');
    }
  }

  /**
   * Generate and store today's summary
   */
  async generateAndStoreSummary() {
    const today = new Date().toISOString().split('T')[0]; // YYYY-MM-DD

    try {
      log.info('Generating daily summary', { date: today });

      // Query today's inbox messages
      let inboxMessages = [];
      try {
        const inboxResult = await db.query(
          `SELECT from_address, subject, labels, is_quarantined 
           FROM inbox_messages 
           WHERE received_at >= $1::date AND received_at < ($1::date + interval '1 day')
           ORDER BY received_at DESC
           LIMIT 100`,
          [today]
        );
        inboxMessages = inboxResult.rows;
      } catch (e) {
        log.warn('Failed to query inbox_messages for summary', { error: e.message });
      }

      // Query today's chat messages
      let chatMessages = [];
      try {
        const chatResult = await db.query(
          `SELECT sender_type, content 
           FROM chat_messages 
           WHERE created_at >= $1::date AND created_at < ($1::date + interval '1 day')
           ORDER BY created_at DESC
           LIMIT 100`,
          [today]
        );
        chatMessages = chatResult.rows;
      } catch (e) {
        log.warn('Failed to query chat_messages for summary', { error: e.message });
      }

      // Generate AI summary
      const content = await aiAgentService.generateDailySummary(inboxMessages, chatMessages);

      // Upsert into daily_summaries table
      await db.query(
        `INSERT INTO daily_summaries (summary_date, inbox_count, chat_count, content)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (summary_date) DO UPDATE SET
           inbox_count = EXCLUDED.inbox_count,
           chat_count = EXCLUDED.chat_count,
           content = EXCLUDED.content,
           created_at = NOW()`,
        [today, inboxMessages.length, chatMessages.length, content]
      );

      log.info('Daily summary stored', {
        date: today,
        inboxCount: inboxMessages.length,
        chatCount: chatMessages.length,
        contentLength: content.length,
      });
    } catch (error) {
      log.error('Daily summary generation failed', { date: today, error: error.message });
    }
  }
}

module.exports = new DailySummaryScheduler();
