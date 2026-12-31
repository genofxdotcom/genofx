/**
 * Integration Tracking Service
 * Tracks integration IDs, metadata, and usage analytics
 */

const { query } = require('../config/db');
const { v4: uuidv4 } = require('uuid');

class IntegrationTrackingService {
  /**
   * Create integration record
   */
  async createIntegration(userId, connectorId, metadata = {}) {
    try {
      const integrationId = uuidv4();

      const result = await query(
        `INSERT INTO integrations (id, user_id, connector_id, metadata, created_at)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, user_id, connector_id, metadata, created_at`,
        [integrationId, userId, connectorId, JSON.stringify(metadata), new Date()]
      );

      return result.rows[0];
    } catch (error) {
      console.error('Error creating integration:', error);
      throw error;
    }
  }

  /**
   * Get integration by ID
   */
  async getIntegration(integrationId) {
    try {
      const result = await query(
        `SELECT id, user_id, connector_id, metadata, created_at, updated_at
         FROM integrations
         WHERE id = $1`,
        [integrationId]
      );

      if (!result.rows || result.rows.length === 0) {
        return null;
      }

      return result.rows[0];
    } catch (error) {
      console.error('Error getting integration:', error);
      throw error;
    }
  }

  /**
   * List user integrations
   */
  async listUserIntegrations(userId) {
    try {
      const result = await query(
        `SELECT id, user_id, connector_id, metadata, created_at, updated_at
         FROM integrations
         WHERE user_id = $1
         ORDER BY created_at DESC`,
        [userId]
      );

      return result.rows || [];
    } catch (error) {
      console.error('Error listing user integrations:', error);
      throw error;
    }
  }

  /**
   * Update integration metadata
   */
  async updateIntegrationMetadata(integrationId, metadata) {
    try {
      const result = await query(
        `UPDATE integrations
         SET metadata = $1, updated_at = $2
         WHERE id = $3
         RETURNING id, user_id, connector_id, metadata, created_at, updated_at`,
        [JSON.stringify(metadata), new Date(), integrationId]
      );

      if (!result.rows || result.rows.length === 0) {
        throw new Error('Integration not found');
      }

      return result.rows[0];
    } catch (error) {
      console.error('Error updating integration metadata:', error);
      throw error;
    }
  }

  /**
   * Track integration usage
   */
  async trackUsage(integrationId, action, details = {}) {
    try {
      await query(
        `INSERT INTO integration_usage_logs (integration_id, action, details, created_at)
         VALUES ($1, $2, $3, $4)`,
        [integrationId, action, JSON.stringify(details), new Date()]
      );
    } catch (error) {
      console.error('Error tracking usage:', error);
      // Don't throw - usage tracking should not block operations
    }
  }

  /**
   * Get integration usage stats
   */
  async getUsageStats(integrationId, days = 30) {
    try {
      const result = await query(
        `SELECT action, COUNT(*) as count
         FROM integration_usage_logs
         WHERE integration_id = $1 AND created_at > NOW() - INTERVAL '${days} days'
         GROUP BY action
         ORDER BY count DESC`,
        [integrationId]
      );

      return result.rows || [];
    } catch (error) {
      console.error('Error getting usage stats:', error);
      throw error;
    }
  }

  /**
   * Delete integration
   */
  async deleteIntegration(integrationId) {
    try {
      // Delete usage logs first
      await query(
        `DELETE FROM integration_usage_logs WHERE integration_id = $1`,
        [integrationId]
      );

      // Delete integration
      const result = await query(
        `DELETE FROM integrations WHERE id = $1 RETURNING id`,
        [integrationId]
      );

      return result.rows.length > 0;
    } catch (error) {
      console.error('Error deleting integration:', error);
      throw error;
    }
  }
}

module.exports = new IntegrationTrackingService();
