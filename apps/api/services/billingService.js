/**
 * Billing Service
 * Handles AI credits, billing load, and usage statistics for workspaces
 */

const db = require('../config/db');
const { PLAN_LIMITS } = require('../config/plans');

class BillingService {
  /**
   * Get AI credits for a workspace
   * @param {string} workspaceId - Workspace ID
   * @returns {Promise<{credits: number, limit: number, lastUpdated: string}>}
   */
  async getAICredits(workspaceId) {
    try {
      const query = `
        SELECT 
          COALESCE(w.ai_credits_used, 0) as used,
          COALESCE(w.plan, 'free') as plan,
          COALESCE(w.ai_credits_updated_at, NOW()) as lastUpdated
        FROM workspaces w
        WHERE w.id = $1
      `;
      
      const result = await db.query(query, [workspaceId]);
      
      if (result.rows.length === 0) {
        return {
          used: 0,
          limit: PLAN_LIMITS.free.ai_credits_per_month,
          lastUpdated: new Date().toISOString()
        };
      }
      
      const row = result.rows[0];
      const planLimit = PLAN_LIMITS[row.plan]?.ai_credits_per_month || PLAN_LIMITS.free.ai_credits_per_month;
      
      return {
        used: row.used,
        limit: planLimit,
        lastUpdated: row.lastUpdated
      };
    } catch (error) {
      console.error('[BillingService] Error getting AI credits:', error);
      throw new Error('Failed to retrieve AI credits');
    }
  }

  /**
   * Get billing load for a workspace
   * @param {string} workspaceId - Workspace ID
   * @returns {Promise<{load: number, limit: number, percentage: number}>}
   */
  async getBillingLoad(workspaceId) {
    try {
      const query = `
        SELECT 
          COALESCE(w.api_calls_this_month, 0) as load,
          COALESCE(w.plan, 'free') as plan
        FROM workspaces w
        WHERE w.id = $1
      `;
      
      const result = await db.query(query, [workspaceId]);
      
      if (result.rows.length === 0) {
        const defaultLimit = PLAN_LIMITS.free.apiRateLimits.maxRequests;
        return {
          load: 0,
          limit: defaultLimit,
          percentage: 0
        };
      }
      
      const row = result.rows[0];
      const planLimit = PLAN_LIMITS[row.plan]?.apiRateLimits?.maxRequests || PLAN_LIMITS.free.apiRateLimits.maxRequests;
      const percentage = Math.round((row.load / planLimit) * 100);
      
      return {
        load: row.load,
        limit: planLimit,
        percentage
      };
    } catch (error) {
      console.error('[BillingService] Error getting billing load:', error);
      throw new Error('Failed to retrieve billing load');
    }
  }

  /**
   * Get usage statistics for a workspace
   * @param {string} workspaceId - Workspace ID
   * @returns {Promise<{totalRequests: number, totalCreditsUsed: number, averageRequestSize: number}>}
   */
  async getUsageStats(workspaceId) {
    try {
      const query = `
        SELECT 
          COALESCE(COUNT(*), 0) as totalRequests,
          COALESCE(SUM(credits_used), 0) as totalCreditsUsed,
          COALESCE(AVG(request_size), 0) as averageRequestSize
        FROM api_usage_logs
        WHERE workspace_id = $1 AND created_at >= NOW() - INTERVAL '30 days'
      `;
      
      const result = await db.query(query, [workspaceId]);
      
      if (result.rows.length === 0) {
        return {
          totalRequests: 0,
          totalCreditsUsed: 0,
          averageRequestSize: 0
        };
      }
      
      return {
        totalRequests: parseInt(result.rows[0].totalRequests, 10),
        totalCreditsUsed: parseFloat(result.rows[0].totalCreditsUsed),
        averageRequestSize: parseFloat(result.rows[0].averageRequestSize)
      };
    } catch (error) {
      console.error('[BillingService] Error getting usage stats:', error);
      throw new Error('Failed to retrieve usage statistics');
    }
  }
}

module.exports = new BillingService();
