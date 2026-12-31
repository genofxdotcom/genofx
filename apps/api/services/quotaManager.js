'use strict';

const { v4: uuidv4 } = require('uuid');

/**
 * QuotaManager Service
 * 
 * Manages connector quotas and limits for workspaces.
 * Enforces plan-based connector limits and tracks usage.
 * 
 * **Validates: Requirements 8.1, 8.2, 8.3, 8.4, 8.5, 8.6**
 */
class QuotaManager {
  constructor(db) {
    if (!db) {
      throw new Error('Database connection is required');
    }
    this.db = db;
  }

  /**
   * Get quota for a workspace
   * 
   * @param {string} workspaceId - Workspace ID
   * @returns {Promise<Object>} Quota object with limits and current usage
   * @throws {Error} If workspace ID is invalid or quota not found
   */
  async getQuota(workspaceId) {
    if (!workspaceId) {
      throw new Error('Valid workspace ID is required');
    }

    try {
      const result = await this.db.query(
        `SELECT 
          id,
          workspace_id,
          plan_id,
          max_connectors,
          max_oauth_connections,
          max_api_calls_per_day,
          current_connectors,
          current_oauth_connections,
          created_at,
          updated_at
        FROM workspace_quotas
        WHERE workspace_id = $1`,
        [workspaceId]
      );

      if (result.rows.length === 0) {
        throw new Error('Quota not found for workspace');
      }

      return result.rows[0];
    } catch (error) {
      throw new Error(`Failed to get quota: ${error.message}`);
    }
  }

  /**
   * Check if quota is available for a new connector
   * 
   * @param {string} workspaceId - Workspace ID
   * @param {number} requiredConnectors - Number of connectors to add (default: 1)
   * @returns {Promise<Object>} Object with available flag and remaining quota
   * @throws {Error} If workspace ID is invalid
   */
  async checkQuotaAvailable(workspaceId, requiredConnectors = 1) {
    if (!workspaceId) {
      throw new Error('Valid workspace ID is required');
    }

    if (requiredConnectors <= 0) {
      throw new Error('Required connectors must be greater than 0');
    }

    try {
      const quota = await this.getQuota(workspaceId);

      const available = quota.current_connectors + requiredConnectors <= quota.max_connectors;
      const remaining = quota.max_connectors - quota.current_connectors;

      return {
        available,
        current: quota.current_connectors,
        limit: quota.max_connectors,
        remaining,
        requiredConnectors,
        message: available
          ? `Quota available. ${remaining} connector(s) remaining.`
          : `Quota exceeded. Limit: ${quota.max_connectors}, Current: ${quota.current_connectors}`,
      };
    } catch (error) {
      throw new Error(`Failed to check quota availability: ${error.message}`);
    }
  }

  /**
   * Increment connector usage
   * 
   * @param {string} workspaceId - Workspace ID
   * @param {number} amount - Number of connectors to add (default: 1)
   * @returns {Promise<Object>} Updated quota
   * @throws {Error} If quota would be exceeded or workspace ID is invalid
   */
  async incrementUsage(workspaceId, amount = 1) {
    if (!workspaceId) {
      throw new Error('Valid workspace ID is required');
    }

    if (amount <= 0) {
      throw new Error('Amount must be greater than 0');
    }

    try {
      // Check if quota is available
      const quotaCheck = await this.checkQuotaAvailable(workspaceId, amount);
      if (!quotaCheck.available) {
        const error = new Error(quotaCheck.message);
        error.code = 'QUOTA_EXCEEDED';
        error.statusCode = 429;
        throw error;
      }

      // Increment usage
      const result = await this.db.query(
        `UPDATE workspace_quotas
        SET current_connectors = current_connectors + $1,
            updated_at = CURRENT_TIMESTAMP
        WHERE workspace_id = $2
        RETURNING 
          id,
          workspace_id,
          plan_id,
          max_connectors,
          current_connectors,
          updated_at`,
        [amount, workspaceId]
      );

      if (result.rows.length === 0) {
        throw new Error('Failed to update quota');
      }

      return result.rows[0];
    } catch (error) {
      throw error;
    }
  }

  /**
   * Decrement connector usage
   * 
   * @param {string} workspaceId - Workspace ID
   * @param {number} amount - Number of connectors to remove (default: 1)
   * @returns {Promise<Object>} Updated quota
   * @throws {Error} If workspace ID is invalid or usage would go negative
   */
  async decrementUsage(workspaceId, amount = 1) {
    if (!workspaceId) {
      throw new Error('Valid workspace ID is required');
    }

    if (amount <= 0) {
      throw new Error('Amount must be greater than 0');
    }

    try {
      // Get current quota to check if decrement would go negative
      const quota = await this.getQuota(workspaceId);

      if (quota.current_connectors - amount < 0) {
        throw new Error('Cannot decrement usage below 0');
      }

      // Decrement usage
      const result = await this.db.query(
        `UPDATE workspace_quotas
        SET current_connectors = GREATEST(0, current_connectors - $1),
            updated_at = CURRENT_TIMESTAMP
        WHERE workspace_id = $2
        RETURNING 
          id,
          workspace_id,
          plan_id,
          max_connectors,
          current_connectors,
          updated_at`,
        [amount, workspaceId]
      );

      if (result.rows.length === 0) {
        throw new Error('Failed to update quota');
      }

      return result.rows[0];
    } catch (error) {
      throw error;
    }
  }

  /**
   * Update quota for a plan change
   * 
   * @param {string} workspaceId - Workspace ID
   * @param {string} newPlanId - New plan ID
   * @param {number} newMaxConnectors - New max connectors limit
   * @returns {Promise<Object>} Updated quota
   * @throws {Error} If workspace ID is invalid or plan change fails
   */
  async updateQuotaForPlan(workspaceId, newPlanId, newMaxConnectors) {
    if (!workspaceId) {
      throw new Error('Valid workspace ID is required');
    }

    if (!newPlanId) {
      throw new Error('New plan ID is required');
    }

    if (newMaxConnectors <= 0) {
      throw new Error('New max connectors must be greater than 0');
    }

    try {
      // Get current quota
      const currentQuota = await this.getQuota(workspaceId);

      // Check if downgrade would violate current usage
      if (newMaxConnectors < currentQuota.current_connectors) {
        const error = new Error(
          `Cannot downgrade plan. Current usage (${currentQuota.current_connectors}) exceeds new limit (${newMaxConnectors}). ` +
          `Please delete ${currentQuota.current_connectors - newMaxConnectors} connector(s) before downgrading.`
        );
        error.code = 'QUOTA_DOWNGRADE_VIOLATION';
        error.statusCode = 400;
        throw error;
      }

      // Update quota
      const result = await this.db.query(
        `UPDATE workspace_quotas
        SET plan_id = $1,
            max_connectors = $2,
            updated_at = CURRENT_TIMESTAMP
        WHERE workspace_id = $3
        RETURNING 
          id,
          workspace_id,
          plan_id,
          max_connectors,
          current_connectors,
          updated_at`,
        [newPlanId, newMaxConnectors, workspaceId]
      );

      if (result.rows.length === 0) {
        throw new Error('Failed to update quota for plan');
      }

      return result.rows[0];
    } catch (error) {
      throw error;
    }
  }

  /**
   * Initialize quota for a new workspace
   * 
   * @param {string} workspaceId - Workspace ID
   * @param {string} planId - Plan ID (default: 'free')
   * @param {number} maxConnectors - Max connectors for plan (default: 10)
   * @returns {Promise<Object>} Created quota
   * @throws {Error} If workspace ID is invalid or quota already exists
   */
  async initializeQuota(workspaceId, planId = 'free', maxConnectors = 10) {
    if (!workspaceId) {
      throw new Error('Valid workspace ID is required');
    }

    if (!planId) {
      throw new Error('Plan ID is required');
    }

    if (maxConnectors <= 0) {
      throw new Error('Max connectors must be greater than 0');
    }

    try {
      const quotaId = uuidv4();

      const result = await this.db.query(
        `INSERT INTO workspace_quotas (
          id,
          workspace_id,
          plan_id,
          max_connectors,
          max_oauth_connections,
          max_api_calls_per_day,
          current_connectors,
          current_oauth_connections,
          created_at,
          updated_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
        RETURNING 
          id,
          workspace_id,
          plan_id,
          max_connectors,
          current_connectors,
          created_at`,
        [
          quotaId,
          workspaceId,
          planId,
          maxConnectors,
          5, // max_oauth_connections
          10000, // max_api_calls_per_day
          0, // current_connectors
          0, // current_oauth_connections
        ]
      );

      if (result.rows.length === 0) {
        throw new Error('Failed to initialize quota');
      }

      return result.rows[0];
    } catch (error) {
      if (error.message.includes('duplicate key')) {
        throw new Error('Quota already exists for workspace');
      }
      throw new Error(`Failed to initialize quota: ${error.message}`);
    }
  }

  /**
   * Get quota usage percentage
   * 
   * @param {string} workspaceId - Workspace ID
   * @returns {Promise<number>} Usage percentage (0-100)
   * @throws {Error} If workspace ID is invalid
   */
  async getUsagePercentage(workspaceId) {
    if (!workspaceId) {
      throw new Error('Valid workspace ID is required');
    }

    try {
      const quota = await this.getQuota(workspaceId);
      return Math.round((quota.current_connectors / quota.max_connectors) * 100);
    } catch (error) {
      throw new Error(`Failed to get usage percentage: ${error.message}`);
    }
  }

  /**
   * Check if workspace is at quota limit
   * 
   * @param {string} workspaceId - Workspace ID
   * @returns {Promise<boolean>} True if at limit
   * @throws {Error} If workspace ID is invalid
   */
  async isAtLimit(workspaceId) {
    if (!workspaceId) {
      throw new Error('Valid workspace ID is required');
    }

    try {
      const quota = await this.getQuota(workspaceId);
      return quota.current_connectors >= quota.max_connectors;
    } catch (error) {
      throw new Error(`Failed to check if at limit: ${error.message}`);
    }
  }

  /**
   * Get remaining quota
   * 
   * @param {string} workspaceId - Workspace ID
   * @returns {Promise<number>} Number of remaining connectors
   * @throws {Error} If workspace ID is invalid
   */
  async getRemaining(workspaceId) {
    if (!workspaceId) {
      throw new Error('Valid workspace ID is required');
    }

    try {
      const quota = await this.getQuota(workspaceId);
      return Math.max(0, quota.max_connectors - quota.current_connectors);
    } catch (error) {
      throw new Error(`Failed to get remaining quota: ${error.message}`);
    }
  }

  /**
   * Reset quota to zero usage (admin only)
   * 
   * @param {string} workspaceId - Workspace ID
   * @returns {Promise<Object>} Updated quota
   * @throws {Error} If workspace ID is invalid
   */
  async resetUsage(workspaceId) {
    if (!workspaceId) {
      throw new Error('Valid workspace ID is required');
    }

    try {
      const result = await this.db.query(
        `UPDATE workspace_quotas
        SET current_connectors = 0,
            current_oauth_connections = 0,
            updated_at = CURRENT_TIMESTAMP
        WHERE workspace_id = $1
        RETURNING 
          id,
          workspace_id,
          plan_id,
          max_connectors,
          current_connectors,
          updated_at`,
        [workspaceId]
      );

      if (result.rows.length === 0) {
        throw new Error('Failed to reset usage');
      }

      return result.rows[0];
    } catch (error) {
      throw new Error(`Failed to reset usage: ${error.message}`);
    }
  }
}

module.exports = QuotaManager;
