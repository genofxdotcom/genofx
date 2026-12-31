/**
 * Connector Validator Service
 * Validates connector configuration during app installation
 * Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6, 11.1-11.7
 */

const db = require('../config/database');

class ConnectorValidator {
  /**
   * Validate that all required connectors are configured
   * @param {string} workspaceId - The workspace ID
   * @param {Array} requiredConnectors - Required connectors
   * @returns {Promise<Object>} Validation result
   */
  async validateRequiredConnectors(workspaceId, requiredConnectors) {
    if (!workspaceId) {
      throw new Error('Workspace ID is required');
    }

    if (!Array.isArray(requiredConnectors)) {
      throw new Error('Required connectors must be an array');
    }

    try {
      // Get configured connectors in workspace
      const configuredResult = await db.query(
        `SELECT DISTINCT connector_id, status FROM connector_credentials
         WHERE workspace_id = $1 AND status = 'active'`,
        [workspaceId]
      );

      const configuredConnectorIds = new Set(
        configuredResult.rows.map((r) => r.connector_id)
      );

      // Validate each required connector
      const validationResults = {
        valid: true,
        missingConnectors: [],
        configuredConnectors: [],
        optionalConnectors: [],
        errors: [],
      };

      for (const connector of requiredConnectors) {
        const isConfigured = configuredConnectorIds.has(connector.id);

        if (isConfigured) {
          validationResults.configuredConnectors.push({
            id: connector.id,
            name: connector.name,
            permissionLevel: connector.permissionLevel,
          });
        } else if (connector.isRequired === false) {
          validationResults.optionalConnectors.push({
            id: connector.id,
            name: connector.name,
            permissionLevel: connector.permissionLevel,
          });
        } else {
          validationResults.valid = false;
          validationResults.missingConnectors.push({
            id: connector.id,
            name: connector.name,
            permissionLevel: connector.permissionLevel,
            error: `Required connector "${connector.name}" is not configured`,
          });
        }
      }

      return validationResults;
    } catch (error) {
      throw new Error(`Failed to validate required connectors: ${error.message}`);
    }
  }

  /**
   * Validate connector configuration
   * @param {string} workspaceId - The workspace ID
   * @param {string} connectorId - The connector ID
   * @returns {Promise<Object>} Validation result
   */
  async validateConnectorConfiguration(workspaceId, connectorId) {
    if (!workspaceId) {
      throw new Error('Workspace ID is required');
    }

    if (!connectorId) {
      throw new Error('Connector ID is required');
    }

    try {
      // Get connector credential
      const credentialResult = await db.query(
        `SELECT * FROM connector_credentials
         WHERE workspace_id = $1 AND connector_id = $2 AND status = 'active'
         LIMIT 1`,
        [workspaceId, connectorId]
      );

      if (credentialResult.rows.length === 0) {
        return {
          valid: false,
          configured: false,
          error: `Connector "${connectorId}" is not configured in this workspace`,
        };
      }

      const credential = credentialResult.rows[0];

      // Get connector metadata
      const metadataResult = await db.query(
        'SELECT * FROM connector_metadata WHERE id = $1',
        [connectorId]
      );

      if (metadataResult.rows.length === 0) {
        return {
          valid: false,
          configured: true,
          error: `Connector metadata not found for "${connectorId}"`,
        };
      }

      const metadata = metadataResult.rows[0];

      return {
        valid: true,
        configured: true,
        credential: {
          id: credential.id,
          name: credential.name,
          status: credential.status,
          lastTestedAt: credential.last_tested_at,
          lastTestedStatus: credential.last_tested_status,
        },
        metadata: {
          id: metadata.id,
          name: metadata.name,
          category: metadata.category,
          type: metadata.type,
          authMethods: metadata.auth_methods,
        },
      };
    } catch (error) {
      throw new Error(`Failed to validate connector configuration: ${error.message}`);
    }
  }

  /**
   * Validate connector permissions
   * @param {string} workspaceId - The workspace ID
   * @param {string} appId - The app ID
   * @param {string} connectorId - The connector ID
   * @returns {Promise<Object>} Validation result
   */
  async validateConnectorPermissions(workspaceId, appId, connectorId) {
    if (!workspaceId) {
      throw new Error('Workspace ID is required');
    }

    if (!appId) {
      throw new Error('App ID is required');
    }

    if (!connectorId) {
      throw new Error('Connector ID is required');
    }

    try {
      // Get connector permissions
      const permissionResult = await db.query(
        `SELECT * FROM connector_permissions
         WHERE workspace_id = $1 AND connector_id = $2 AND app_id = $3`,
        [workspaceId, connectorId, appId]
      );

      if (permissionResult.rows.length === 0) {
        return {
          valid: false,
          hasPermission: false,
          error: `App does not have permission to access connector "${connectorId}"`,
        };
      }

      const permission = permissionResult.rows[0];

      return {
        valid: true,
        hasPermission: true,
        permission: {
          id: permission.id,
          permissionLevel: permission.permission_level,
          grantedAt: permission.granted_at,
          expiresAt: permission.expires_at,
        },
      };
    } catch (error) {
      throw new Error(`Failed to validate connector permissions: ${error.message}`);
    }
  }

  /**
   * Validate connector quota
   * @param {string} workspaceId - The workspace ID
   * @returns {Promise<Object>} Validation result
   */
  async validateConnectorQuota(workspaceId) {
    if (!workspaceId) {
      throw new Error('Workspace ID is required');
    }

    try {
      // Get workspace quota
      const quotaResult = await db.query(
        'SELECT * FROM workspace_quotas WHERE workspace_id = $1',
        [workspaceId]
      );

      if (quotaResult.rows.length === 0) {
        return {
          valid: false,
          error: 'Workspace quota not found',
        };
      }

      const quota = quotaResult.rows[0];

      // Get current connector count
      const countResult = await db.query(
        `SELECT COUNT(DISTINCT connector_id) as count FROM connector_credentials
         WHERE workspace_id = $1 AND status = 'active'`,
        [workspaceId]
      );

      const currentCount = parseInt(countResult.rows[0].count, 10);

      return {
        valid: currentCount < quota.max_connectors,
        currentCount,
        maxCount: quota.max_connectors,
        remaining: quota.max_connectors - currentCount,
        error:
          currentCount >= quota.max_connectors
            ? `Connector limit reached (${currentCount}/${quota.max_connectors})`
            : null,
      };
    } catch (error) {
      throw new Error(`Failed to validate connector quota: ${error.message}`);
    }
  }

  /**
   * Validate all aspects of connector installation
   * @param {string} workspaceId - The workspace ID
   * @param {string} appId - The app ID
   * @param {Array} requiredConnectors - Required connectors
   * @returns {Promise<Object>} Complete validation result
   */
  async validateInstallation(workspaceId, appId, requiredConnectors) {
    if (!workspaceId) {
      throw new Error('Workspace ID is required');
    }

    if (!appId) {
      throw new Error('App ID is required');
    }

    if (!Array.isArray(requiredConnectors)) {
      throw new Error('Required connectors must be an array');
    }

    try {
      const validationResult = {
        valid: true,
        errors: [],
        warnings: [],
        connectorValidations: [],
      };

      // Validate quota
      const quotaValidation = await this.validateConnectorQuota(workspaceId);
      if (!quotaValidation.valid) {
        validationResult.valid = false;
        validationResult.errors.push(quotaValidation.error);
      }

      // Validate each connector
      for (const connector of requiredConnectors) {
        const configValidation = await this.validateConnectorConfiguration(
          workspaceId,
          connector.id
        );

        const permissionValidation = await this.validateConnectorPermissions(
          workspaceId,
          appId,
          connector.id
        );

        const connectorValidation = {
          connectorId: connector.id,
          connectorName: connector.name,
          isRequired: connector.isRequired !== false,
          configured: configValidation.configured,
          hasPermission: permissionValidation.hasPermission,
          valid: configValidation.valid && permissionValidation.valid,
        };

        validationResult.connectorValidations.push(connectorValidation);

        if (!connectorValidation.valid) {
          if (connectorValidation.isRequired) {
            validationResult.valid = false;
            if (!configValidation.configured) {
              validationResult.errors.push(
                `Required connector "${connector.name}" is not configured`
              );
            }
            if (!permissionValidation.hasPermission) {
              validationResult.errors.push(
                `App does not have permission to access "${connector.name}"`
              );
            }
          } else {
            validationResult.warnings.push(
              `Optional connector "${connector.name}" is not available`
            );
          }
        }
      }

      return validationResult;
    } catch (error) {
      throw new Error(`Failed to validate installation: ${error.message}`);
    }
  }

  /**
   * Get validation error messages
   * @param {Object} validationResult - Validation result
   * @returns {Array} Array of error messages
   */
  getErrorMessages(validationResult) {
    const messages = [];

    if (validationResult.errors) {
      messages.push(...validationResult.errors);
    }

    if (validationResult.missingConnectors) {
      validationResult.missingConnectors.forEach((connector) => {
        messages.push(connector.error);
      });
    }

    return messages;
  }

  /**
   * Get validation warning messages
   * @param {Object} validationResult - Validation result
   * @returns {Array} Array of warning messages
   */
  getWarningMessages(validationResult) {
    const messages = [];

    if (validationResult.warnings) {
      messages.push(...validationResult.warnings);
    }

    if (validationResult.optionalConnectors) {
      validationResult.optionalConnectors.forEach((connector) => {
        messages.push(`Optional connector "${connector.name}" is not configured`);
      });
    }

    return messages;
  }
}

module.exports = ConnectorValidator;
