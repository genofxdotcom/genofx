/**
 * Usage Logging Service
 * Logs all chat requests, credit transactions, and performance metrics.
 */

const { query } = require('../config/db');
const { log } = require('../utils/logger');

class UsageLoggingService {
  /**
   * Log a chat request
   * @param {object} data - Request data
   */
  async logChatRequest(data) {
    try {
      const {
        userId,
        workspaceId,
        sessionId,
        modelTier,
        creditsUsed,
        tokensInput,
        tokensOutput,
        mode,
        enabledSkills,
        lambdaInvocationTimeMs,
        responseTimeMs,
        success,
        errorMessage,
      } = data;

      await query(
        `INSERT INTO ai_usage_logs (
          user_id, workspace_id, session_id, model_tier, credits_used,
          tokens_input, tokens_output, total_tokens, mode, enabled_skills,
          lambda_invocation_time_ms, response_time_ms, success, error_message
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
        [
          userId,
          workspaceId,
          sessionId,
          modelTier,
          creditsUsed,
          tokensInput,
          tokensOutput,
          (tokensInput || 0) + (tokensOutput || 0),
          mode,
          JSON.stringify(enabledSkills || []),
          lambdaInvocationTimeMs,
          responseTimeMs,
          success !== false,
          errorMessage,
        ]
      );

      log.info('[usageLogging] Chat request logged', {
        userId,
        workspaceId,
        modelTier,
        creditsUsed,
      });
    } catch (error) {
      log.error('[usageLogging] Error logging chat request', { error: error.message });
      // Don't throw - logging failures shouldn't break the request
    }
  }

  /**
   * Log a credit transaction
   * @param {object} data - Transaction data
   */
  async logCreditTransaction(data) {
    try {
      const {
        userId,
        workspaceId,
        transactionType, // 'allocation', 'deduction', 'refund'
        amount,
        reason,
        modelTier,
      } = data;

      await query(
        `INSERT INTO credit_transactions (
          user_id, workspace_id, transaction_type, amount, reason, model_tier
        ) VALUES ($1, $2, $3, $4, $5, $6)`,
        [userId, workspaceId, transactionType, amount, reason, modelTier]
      );

      log.info('[usageLogging] Credit transaction logged', {
        userId,
        workspaceId,
        transactionType,
        amount,
      });
    } catch (error) {
      log.error('[usageLogging] Error logging credit transaction', { error: error.message });
    }
  }

  /**
   * Get usage statistics for a user
   * @param {string} userId - User ID
   * @param {string} workspaceId - Workspace ID
   * @param {object} options - Query options
   */
  async getUserUsageStats(userId, workspaceId, options = {}) {
    try {
      const { startDate, endDate, modelTier } = options;

      let whereClause = 'WHERE user_id = $1 AND workspace_id = $2';
      const params = [userId, workspaceId];
      let paramIndex = 3;

      if (startDate) {
        whereClause += ` AND created_at >= $${paramIndex}`;
        params.push(startDate);
        paramIndex++;
      }

      if (endDate) {
        whereClause += ` AND created_at <= $${paramIndex}`;
        params.push(endDate);
        paramIndex++;
      }

      if (modelTier) {
        whereClause += ` AND model_tier = $${paramIndex}`;
        params.push(modelTier);
        paramIndex++;
      }

      const result = await query(
        `SELECT
          COUNT(*) as total_requests,
          SUM(credits_used) as total_credits_used,
          SUM(tokens_input) as total_tokens_input,
          SUM(tokens_output) as total_tokens_output,
          AVG(response_time_ms) as avg_response_time_ms,
          MAX(response_time_ms) as max_response_time_ms,
          MIN(response_time_ms) as min_response_time_ms,
          SUM(CASE WHEN success = true THEN 1 ELSE 0 END) as successful_requests,
          SUM(CASE WHEN success = false THEN 1 ELSE 0 END) as failed_requests
        FROM ai_usage_logs
        ${whereClause}`,
        params
      );

      return result.rows[0] || {
        total_requests: 0,
        total_credits_used: 0,
        total_tokens_input: 0,
        total_tokens_output: 0,
        avg_response_time_ms: 0,
        successful_requests: 0,
        failed_requests: 0,
      };
    } catch (error) {
      log.error('[usageLogging] Error getting usage stats', { userId, workspaceId, error: error.message });
      throw error;
    }
  }

  /**
   * Get usage by model tier
   * @param {string} userId - User ID
   * @param {string} workspaceId - Workspace ID
   */
  async getUsageByTier(userId, workspaceId) {
    try {
      const result = await query(
        `SELECT
          model_tier,
          COUNT(*) as request_count,
          SUM(credits_used) as total_credits,
          AVG(response_time_ms) as avg_response_time_ms
        FROM ai_usage_logs
        WHERE user_id = $1 AND workspace_id = $2
        GROUP BY model_tier
        ORDER BY total_credits DESC`,
        [userId, workspaceId]
      );

      return result.rows;
    } catch (error) {
      log.error('[usageLogging] Error getting usage by tier', { userId, workspaceId, error: error.message });
      throw error;
    }
  }

  /**
   * Get usage by mode
   * @param {string} userId - User ID
   * @param {string} workspaceId - Workspace ID
   */
  async getUsageByMode(userId, workspaceId) {
    try {
      const result = await query(
        `SELECT
          mode,
          COUNT(*) as request_count,
          SUM(credits_used) as total_credits,
          AVG(response_time_ms) as avg_response_time_ms
        FROM ai_usage_logs
        WHERE user_id = $1 AND workspace_id = $2
        GROUP BY mode
        ORDER BY request_count DESC`,
        [userId, workspaceId]
      );

      return result.rows;
    } catch (error) {
      log.error('[usageLogging] Error getting usage by mode', { userId, workspaceId, error: error.message });
      throw error;
    }
  }

  /**
   * Get workspace-wide usage statistics
   * @param {string} workspaceId - Workspace ID
   */
  async getWorkspaceUsageStats(workspaceId) {
    try {
      const result = await query(
        `SELECT
          COUNT(DISTINCT user_id) as active_users,
          COUNT(*) as total_requests,
          SUM(credits_used) as total_credits_used,
          AVG(response_time_ms) as avg_response_time_ms,
          SUM(CASE WHEN success = true THEN 1 ELSE 0 END) as successful_requests,
          SUM(CASE WHEN success = false THEN 1 ELSE 0 END) as failed_requests
        FROM ai_usage_logs
        WHERE workspace_id = $1`,
        [workspaceId]
      );

      return result.rows[0] || {
        active_users: 0,
        total_requests: 0,
        total_credits_used: 0,
        avg_response_time_ms: 0,
        successful_requests: 0,
        failed_requests: 0,
      };
    } catch (error) {
      log.error('[usageLogging] Error getting workspace usage stats', { workspaceId, error: error.message });
      throw error;
    }
  }
}

module.exports = new UsageLoggingService();
