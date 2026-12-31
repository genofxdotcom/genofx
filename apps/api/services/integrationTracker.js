/**
 * Integration Tracker Service
 * Tracks app-to-connector mappings and manages Integration IDs
 * Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6
 */

const db = require('../config/database');
const AppManifestParser = require('./appManifestParser');

class IntegrationTracker {
  constructor() {
    this.parser = new AppManifestParser();
  }

  /**
   * Create Integration ID for an app
   * @param {string} appId - The app ID
   * @param {Array} requiredConnectors - Required connectors
   * @returns {Promise<Object>} Created Integration ID record
   */
  async createIntegrationId(appId, requiredConnectors) {
    if (!appId) {
      throw new Error('App ID is required');
    }

    if (!Array.isArray(requiredConnectors)) {
      throw new Error('Required connectors must be an array');
    }

    // Generate Integration ID
    const integrationId = this.parser.generateIntegrationId(appId, requiredConnectors);

    try {
      // Check if Integration ID already exists
      const existing = await db.query(
        'SELECT * FROM app_integrations WHERE app_id = $1',
        [appId]
      );

      if (existing.rows.length > 0) {
        // Update existing Integration ID
        const result = await db.query(
          `UPDATE app_integrations 
           SET integration_id = $1, connector_ids = $2, updated_at = NOW()
           WHERE app_id = $3
           RETURNING *`,
          [integrationId, JSON.stringify(requiredConnectors), appId]
        );
        return result.rows[0];
      }

      // Create new Integration ID record
      const result = await db.query(
        `INSERT INTO app_integrations (app_id, integration_id, connector_ids, created_at, updated_at)
         VALUES ($1, $2, $3, NOW(), NOW())
         RETURNING *`,
        [appId, integrationId, JSON.stringify(requiredConnectors)]
      );

      return result.rows[0];
    } catch (error) {
      throw new Error(`Failed to create Integration ID: ${error.message}`);
    }
  }

  /**
   * Get Integration ID for an app
   * @param {string} appId - The app ID
   * @returns {Promise<Object>} Integration ID record
   */
  async getIntegrationId(appId) {
    if (!appId) {
      throw new Error('App ID is required');
    }

    try {
      const result = await db.query(
        'SELECT * FROM app_integrations WHERE app_id = $1',
        [appId]
      );

      if (result.rows.length === 0) {
        return null;
      }

      return result.rows[0];
    } catch (error) {
      throw new Error(`Failed to get Integration ID: ${error.message}`);
    }
  }

  /**
   * Get Integration ID by integration ID string
   * @param {string} integrationId - The integration ID string
   * @returns {Promise<Object>} Integration ID record
   */
  async getIntegrationIdByString(integrationId) {
    if (!integrationId) {
      throw new Error('Integration ID is required');
    }

    try {
      const result = await db.query(
        'SELECT * FROM app_integrations WHERE integration_id = $1',
        [integrationId]
      );

      if (result.rows.length === 0) {
        return null;
      }

      return result.rows[0];
    } catch (error) {
      throw new Error(`Failed to get Integration ID: ${error.message}`);
    }
  }

  /**
   * Update Integration ID for an app
   * @param {string} appId - The app ID
   * @param {Array} requiredConnectors - Updated required connectors
   * @returns {Promise<Object>} Updated Integration ID record
   */
  async updateIntegrationId(appId, requiredConnectors) {
    if (!appId) {
      throw new Error('App ID is required');
    }

    if (!Array.isArray(requiredConnectors)) {
      throw new Error('Required connectors must be an array');
    }

    try {
      // Generate new Integration ID
      const integrationId = this.parser.generateIntegrationId(appId, requiredConnectors);

      // Update Integration ID record
      const result = await db.query(
        `UPDATE app_integrations 
         SET integration_id = $1, connector_ids = $2, updated_at = NOW()
         WHERE app_id = $3
         RETURNING *`,
        [integrationId, JSON.stringify(requiredConnectors), appId]
      );

      if (result.rows.length === 0) {
        throw new Error('Integration ID not found');
      }

      return result.rows[0];
    } catch (error) {
      throw new Error(`Failed to update Integration ID: ${error.message}`);
    }
  }

  /**
   * Delete Integration ID for an app
   * @param {string} appId - The app ID
   * @returns {Promise<boolean>} Success status
   */
  async deleteIntegrationId(appId) {
    if (!appId) {
      throw new Error('App ID is required');
    }

    try {
      const result = await db.query(
        'DELETE FROM app_integrations WHERE app_id = $1 RETURNING *',
        [appId]
      );

      return result.rows.length > 0;
    } catch (error) {
      throw new Error(`Failed to delete Integration ID: ${error.message}`);
    }
  }

  /**
   * List app connectors for an app
   * @param {string} appId - The app ID
   * @returns {Promise<Array>} Array of connectors
   */
  async listAppConnectors(appId) {
    if (!appId) {
      throw new Error('App ID is required');
    }

    try {
      const result = await db.query(
        `SELECT ac.*, cm.name, cm.description, cm.icon_url, cm.category, cm.type
         FROM app_connectors ac
         LEFT JOIN connector_metadata cm ON ac.connector_id = cm.id
         WHERE ac.app_id = $1
         ORDER BY ac.created_at DESC`,
        [appId]
      );

      return result.rows;
    } catch (error) {
      throw new Error(`Failed to list app connectors: ${error.message}`);
    }
  }

  /**
   * Add connector to app
   * @param {string} appId - The app ID
   * @param {string} connectorId - The connector ID
   * @param {Object} options - Additional options
   * @returns {Promise<Object>} Created app connector record
   */
  async addConnectorToApp(appId, connectorId, options = {}) {
    if (!appId) {
      throw new Error('App ID is required');
    }

    if (!connectorId) {
      throw new Error('Connector ID is required');
    }

    try {
      // Check if connector already added
      const existing = await db.query(
        'SELECT * FROM app_connectors WHERE app_id = $1 AND connector_id = $2',
        [appId, connectorId]
      );

      if (existing.rows.length > 0) {
        return existing.rows[0];
      }

      // Add connector to app
      const result = await db.query(
        `INSERT INTO app_connectors (app_id, connector_id, is_required, permission_level, created_at)
         VALUES ($1, $2, $3, $4, NOW())
         RETURNING *`,
        [
          appId,
          connectorId,
          options.isRequired !== false,
          options.permissionLevel || 'read',
        ]
      );

      return result.rows[0];
    } catch (error) {
      throw new Error(`Failed to add connector to app: ${error.message}`);
    }
  }

  /**
   * Remove connector from app
   * @param {string} appId - The app ID
   * @param {string} connectorId - The connector ID
   * @returns {Promise<boolean>} Success status
   */
  async removeConnectorFromApp(appId, connectorId) {
    if (!appId) {
      throw new Error('App ID is required');
    }

    if (!connectorId) {
      throw new Error('Connector ID is required');
    }

    try {
      const result = await db.query(
        'DELETE FROM app_connectors WHERE app_id = $1 AND connector_id = $2 RETURNING *',
        [appId, connectorId]
      );

      return result.rows.length > 0;
    } catch (error) {
      throw new Error(`Failed to remove connector from app: ${error.message}`);
    }
  }

  /**
   * Get apps using a connector
   * @param {string} connectorId - The connector ID
   * @returns {Promise<Array>} Array of apps
   */
  async getAppsUsingConnector(connectorId) {
    if (!connectorId) {
      throw new Error('Connector ID is required');
    }

    try {
      const result = await db.query(
        `SELECT DISTINCT a.* FROM apps a
         INNER JOIN app_connectors ac ON a.id = ac.app_id
         WHERE ac.connector_id = $1
         ORDER BY a.created_at DESC`,
        [connectorId]
      );

      return result.rows;
    } catch (error) {
      throw new Error(`Failed to get apps using connector: ${error.message}`);
    }
  }

  /**
   * Validate connector availability for app installation
   * @param {string} workspaceId - The workspace ID
   * @param {string} appId - The app ID
   * @returns {Promise<Object>} Validation result with missing connectors
   */
  async validateConnectorAvailability(workspaceId, appId) {
    if (!workspaceId) {
      throw new Error('Workspace ID is required');
    }

    if (!appId) {
      throw new Error('App ID is required');
    }

    try {
      // Get required connectors for app
      const appConnectors = await this.listAppConnectors(appId);

      if (appConnectors.length === 0) {
        return {
          valid: true,
          missingConnectors: [],
          configuredConnectors: [],
        };
      }

      // Check which connectors are configured in workspace
      const configuredResult = await db.query(
        `SELECT DISTINCT connector_id FROM connector_credentials
         WHERE workspace_id = $1 AND status = 'active'`,
        [workspaceId]
      );

      const configuredConnectorIds = new Set(
        configuredResult.rows.map((r) => r.connector_id)
      );

      // Find missing required connectors
      const missingConnectors = appConnectors.filter(
        (connector) => connector.is_required && !configuredConnectorIds.has(connector.connector_id)
      );

      const configuredConnectors = appConnectors.filter((connector) =>
        configuredConnectorIds.has(connector.connector_id)
      );

      return {
        valid: missingConnectors.length === 0,
        missingConnectors,
        configuredConnectors,
      };
    } catch (error) {
      throw new Error(`Failed to validate connector availability: ${error.message}`);
    }
  }

  /**
   * Get Integration ID statistics
   * @returns {Promise<Object>} Statistics
   */
  async getStatistics() {
    try {
      const totalAppsResult = await db.query(
        'SELECT COUNT(*) as count FROM app_integrations'
      );

      const totalConnectorsResult = await db.query(
        'SELECT COUNT(*) as count FROM app_connectors'
      );

      const appsWithConnectorsResult = await db.query(
        `SELECT COUNT(DISTINCT app_id) as count FROM app_connectors`
      );

      return {
        totalApps: parseInt(totalAppsResult.rows[0].count, 10),
        totalConnectors: parseInt(totalConnectorsResult.rows[0].count, 10),
        appsWithConnectors: parseInt(appsWithConnectorsResult.rows[0].count, 10),
      };
    } catch (error) {
      throw new Error(`Failed to get statistics: ${error.message}`);
    }
  }
}

module.exports = IntegrationTracker;
