/**
 * Connector Health Monitoring Service
 * Monitors Airbyte connector availability and health
 * Tracks usage statistics and errors
 * 
 * Validates: Requirements 2.9
 */

const { query } = require('../config/db');
const airbyteBridgeService = require('./airbyteBridgeService');

class ConnectorHealthService {
  constructor() {
    this.checkInterval = 3600000; // 1 hour
    this.isMonitoring = false;
  }

  /**
   * Check connector health
   * @param {string} connectorId - Airbyte connector ID
   * @returns {Promise<Object>} Health status
   */
  async checkConnectorHealth(connectorId) {
    try {
      // Try to get connector metadata
      const metadata = await airbyteBridgeService.getConnectorMetadata(connectorId);

      // Update health status to available
      await this.updateHealthStatus(connectorId, 'available', null);

      return {
        connectorId,
        status: 'available',
        message: 'Connector is available',
        lastCheck: new Date()
      };
    } catch (error) {
      // Update health status to unavailable
      await this.updateHealthStatus(connectorId, 'unavailable', error.message);

      return {
        connectorId,
        status: 'unavailable',
        message: error.message,
        lastCheck: new Date()
      };
    }
  }

  /**
   * Check health of all connectors
   * @returns {Promise<Array>} Health status for all connectors
   */
  async checkAllConnectorsHealth() {
    try {
      const connectors = await airbyteBridgeService.listAvailableConnectors();
      const results = [];

      for (const connector of connectors) {
        try {
          const health = await this.checkConnectorHealth(connector.sourceDefinitionId);
          results.push(health);
        } catch (error) {
          console.error(`Error checking health for ${connector.name}:`, error.message);
        }
      }

      return results;
    } catch (error) {
      console.error('Error checking all connectors health:', error.message);
      throw new Error(`Failed to check connectors health: ${error.message}`);
    }
  }

  /**
   * Update connector health status
   * @private
   */
  async updateHealthStatus(connectorId, status, errorMessage = null) {
    try {
      const result = await query(
        `SELECT check_count, failure_count FROM airbyte_connector_health 
         WHERE connector_id = $1`,
        [connectorId]
      );

      let checkCount = 1;
      let failureCount = 0;

      if (result.rows && result.rows.length > 0) {
        checkCount = result.rows[0].check_count + 1;
        failureCount = result.rows[0].failure_count + (status === 'unavailable' ? 1 : 0);
      } else if (status === 'unavailable') {
        failureCount = 1;
      }

      await query(
        `INSERT INTO airbyte_connector_health 
         (connector_id, connector_name, status, last_check, error_message, check_count, failure_count)
         VALUES ($1, $2, $3, NOW(), $4, $5, $6)
         ON CONFLICT (connector_id) DO UPDATE SET
         status = EXCLUDED.status,
         last_check = NOW(),
         error_message = EXCLUDED.error_message,
         check_count = $5,
         failure_count = $6,
         updated_at = NOW()`,
        [connectorId, connectorId, status, errorMessage, checkCount, failureCount]
      );
    } catch (error) {
      console.error('Error updating health status:', error.message);
      // Don't throw - health update failure shouldn't break the request
    }
  }

  /**
   * Get connector health status
   */
  async getConnectorHealth(connectorId) {
    try {
      const result = await query(
        `SELECT * FROM airbyte_connector_health WHERE connector_id = $1`,
        [connectorId]
      );

      if (result.rows && result.rows.length > 0) {
        return result.rows[0];
      }

      return null;
    } catch (error) {
      console.error('Error getting connector health:', error.message);
      throw new Error(`Failed to get connector health: ${error.message}`);
    }
  }

  /**
   * Get health status for all connectors
   */
  async getAllConnectorsHealth() {
    try {
      const result = await query(
        `SELECT * FROM airbyte_connector_health ORDER BY status, connector_name`
      );

      return result.rows || [];
    } catch (error) {
      console.error('Error getting all connectors health:', error.message);
      throw new Error(`Failed to get connectors health: ${error.message}`);
    }
  }

  /**
   * Get health statistics
   */
  async getHealthStats() {
    try {
      const result = await query(
        `SELECT 
         COUNT(*) as total_connectors,
         COUNT(CASE WHEN status = 'available' THEN 1 END) as available,
         COUNT(CASE WHEN status = 'unavailable' THEN 1 END) as unavailable,
         COUNT(CASE WHEN status = 'degraded' THEN 1 END) as degraded,
         COUNT(CASE WHEN status = 'unknown' THEN 1 END) as unknown,
         AVG(failure_count) as avg_failures,
         MAX(failure_count) as max_failures
         FROM airbyte_connector_health`
      );

      return result.rows[0];
    } catch (error) {
      console.error('Error getting health stats:', error.message);
      throw new Error(`Failed to get health stats: ${error.message}`);
    }
  }

  /**
   * Track connector usage
   */
  async trackUsage(connectorId, workspaceId = null) {
    try {
      await query(
        `INSERT INTO airbyte_connector_usage 
         (connector_id, workspace_id, usage_count, last_used)
         VALUES ($1, $2, 1, NOW())
         ON CONFLICT (connector_id, workspace_id) DO UPDATE SET
         usage_count = usage_count + 1,
         last_used = NOW(),
         updated_at = NOW()`,
        [connectorId, workspaceId]
      );
    } catch (error) {
      console.error('Error tracking usage:', error.message);
      // Don't throw - usage tracking failure shouldn't break the request
    }
  }

  /**
   * Get connector usage statistics
   */
  async getConnectorUsage(connectorId) {
    try {
      const result = await query(
        `SELECT * FROM airbyte_connector_usage WHERE connector_id = $1`,
        [connectorId]
      );

      return result.rows || [];
    } catch (error) {
      console.error('Error getting connector usage:', error.message);
      throw new Error(`Failed to get connector usage: ${error.message}`);
    }
  }

  /**
   * Get top used connectors
   */
  async getTopUsedConnectors(limit = 10) {
    try {
      const result = await query(
        `SELECT connector_id, SUM(usage_count) as total_usage, MAX(last_used) as last_used
         FROM airbyte_connector_usage
         GROUP BY connector_id
         ORDER BY total_usage DESC
         LIMIT $1`,
        [limit]
      );

      return result.rows || [];
    } catch (error) {
      console.error('Error getting top used connectors:', error.message);
      throw new Error(`Failed to get top used connectors: ${error.message}`);
    }
  }

  /**
   * Start health monitoring (runs periodically)
   */
  startMonitoring() {
    if (this.isMonitoring) {
      console.log('Health monitoring already running');
      return;
    }

    this.isMonitoring = true;
    console.log('Starting connector health monitoring...');

    // Check health immediately
    this.checkAllConnectorsHealth().catch(error => {
      console.error('Error in health check:', error.message);
    });

    // Schedule periodic checks
    this.monitoringInterval = setInterval(() => {
      this.checkAllConnectorsHealth().catch(error => {
        console.error('Error in health check:', error.message);
      });
    }, this.checkInterval);
  }

  /**
   * Stop health monitoring
   */
  stopMonitoring() {
    if (this.monitoringInterval) {
      clearInterval(this.monitoringInterval);
      this.isMonitoring = false;
      console.log('Connector health monitoring stopped');
    }
  }
}

module.exports = new ConnectorHealthService();
