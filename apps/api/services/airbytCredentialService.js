/**
 * Airbyte Credential Service
 * Manages storage and retrieval of Airbyte connector credentials
 * Supports both platform-level and user-level credentials
 */

const { query } = require('../config/db');
const encryptionService = require('./encryptionService');
const airbyteBridgeService = require('./airbyteBridgeService');

class AirbytCredentialService {
  /**
   * Store platform-level credentials (shared across all users)
   */
  async storePlatformCredentials(connectorId, connectorName, credentials) {
    try {
      // Encrypt credentials before storing
      const encryptedCredentials = encryptionService.encrypt(JSON.stringify(credentials));

      const result = await query(
        `INSERT INTO airbyte_platform_credentials (connector_id, connector_name, credentials, is_active)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (connector_id) DO UPDATE SET
           credentials = $3,
           connector_name = $2,
           updated_at = CURRENT_TIMESTAMP
         RETURNING id, connector_id, connector_name, is_active, created_at, updated_at`,
        [connectorId, connectorName, encryptedCredentials, true]
      );

      return result.rows[0];
    } catch (error) {
      console.error('Error storing platform credentials:', error.message);
      throw new Error(`Failed to store platform credentials: ${error.message}`);
    }
  }

  /**
   * Store user/workspace-level credentials (isolated per workspace)
   */
  async storeUserCredentials(workspaceId, connectorId, credentials) {
    try {
      // Encrypt credentials before storing
      const encryptedCredentials = encryptionService.encrypt(JSON.stringify(credentials));

      const result = await query(
        `INSERT INTO airbyte_user_credentials (workspace_id, connector_id, credentials)
         VALUES ($1, $2, $3)
         ON CONFLICT (workspace_id, connector_id) DO UPDATE SET
           credentials = $3,
           updated_at = CURRENT_TIMESTAMP
         RETURNING id, workspace_id, connector_id, created_at, updated_at`,
        [workspaceId, connectorId, encryptedCredentials]
      );

      return result.rows[0];
    } catch (error) {
      console.error('Error storing user credentials:', error.message);
      throw new Error(`Failed to store user credentials: ${error.message}`);
    }
  }

  /**
   * Get credentials for a connector (user credentials take precedence over platform)
   */
  async getCredentials(workspaceId, connectorId) {
    try {
      // First check for user-level credentials
      const userResult = await query(
        `SELECT credentials FROM airbyte_user_credentials 
         WHERE workspace_id = $1 AND connector_id = $2`,
        [workspaceId, connectorId]
      );

      if (userResult.rows && userResult.rows.length > 0) {
        const decrypted = encryptionService.decrypt(userResult.rows[0].credentials);
        return {
          type: 'user',
          credentials: JSON.parse(decrypted)
        };
      }

      // Fall back to platform-level credentials
      const platformResult = await query(
        `SELECT credentials FROM airbyte_platform_credentials 
         WHERE connector_id = $1 AND is_active = true`,
        [connectorId]
      );

      if (platformResult.rows && platformResult.rows.length > 0) {
        const decrypted = encryptionService.decrypt(platformResult.rows[0].credentials);
        return {
          type: 'platform',
          credentials: JSON.parse(decrypted)
        };
      }

      return null;
    } catch (error) {
      console.error('Error getting credentials:', error.message);
      throw new Error(`Failed to get credentials: ${error.message}`);
    }
  }

  /**
   * Update credentials
   */
  async updateCredentials(credentialId, newCredentials, isUserCredential = true) {
    try {
      const encryptedCredentials = encryptionService.encrypt(JSON.stringify(newCredentials));

      const table = isUserCredential ? 'airbyte_user_credentials' : 'airbyte_platform_credentials';
      const result = await query(
        `UPDATE ${table} SET credentials = $1, updated_at = CURRENT_TIMESTAMP 
         WHERE id = $2 RETURNING id, updated_at`,
        [encryptedCredentials, credentialId]
      );

      if (!result.rows || result.rows.length === 0) {
        throw new Error('Credential not found');
      }

      return result.rows[0];
    } catch (error) {
      console.error('Error updating credentials:', error.message);
      throw new Error(`Failed to update credentials: ${error.message}`);
    }
  }

  /**
   * Delete credentials
   */
  async deleteCredentials(credentialId, isUserCredential = true) {
    try {
      const table = isUserCredential ? 'airbyte_user_credentials' : 'airbyte_platform_credentials';
      const result = await query(
        `DELETE FROM ${table} WHERE id = $1 RETURNING id`,
        [credentialId]
      );

      if (!result.rows || result.rows.length === 0) {
        throw new Error('Credential not found');
      }

      return { success: true, message: 'Credentials deleted' };
    } catch (error) {
      console.error('Error deleting credentials:', error.message);
      throw new Error(`Failed to delete credentials: ${error.message}`);
    }
  }

  /**
   * Test credentials with Airbyte
   */
  async testCredentials(connectorId, credentials) {
    try {
      const result = await airbyteBridgeService.testConnection(connectorId, credentials);
      return result;
    } catch (error) {
      console.error('Error testing credentials:', error.message);
      return {
        success: false,
        message: error.message
      };
    }
  }

  /**
   * Get all platform credentials
   */
  async getAllPlatformCredentials() {
    try {
      const result = await query(
        `SELECT id, connector_id, connector_name, is_active, created_at, updated_at 
         FROM airbyte_platform_credentials 
         ORDER BY connector_name ASC`
      );

      return result.rows || [];
    } catch (error) {
      console.error('Error getting platform credentials:', error.message);
      throw new Error(`Failed to get platform credentials: ${error.message}`);
    }
  }

  /**
   * Get all user credentials for a workspace
   */
  async getUserCredentialsForWorkspace(workspaceId) {
    try {
      const result = await query(
        `SELECT id, workspace_id, connector_id, created_at, updated_at 
         FROM airbyte_user_credentials 
         WHERE workspace_id = $1 
         ORDER BY created_at DESC`,
        [workspaceId]
      );

      return result.rows || [];
    } catch (error) {
      console.error('Error getting user credentials:', error.message);
      throw new Error(`Failed to get user credentials: ${error.message}`);
    }
  }

  /**
   * Check if credentials exist for a connector
   */
  async hasCredentials(workspaceId, connectorId) {
    try {
      // Check user credentials
      const userResult = await query(
        `SELECT id FROM airbyte_user_credentials 
         WHERE workspace_id = $1 AND connector_id = $2 LIMIT 1`,
        [workspaceId, connectorId]
      );

      if (userResult.rows && userResult.rows.length > 0) {
        return true;
      }

      // Check platform credentials
      const platformResult = await query(
        `SELECT id FROM airbyte_platform_credentials 
         WHERE connector_id = $1 AND is_active = true LIMIT 1`,
        [connectorId]
      );

      return platformResult.rows && platformResult.rows.length > 0;
    } catch (error) {
      console.error('Error checking credentials:', error.message);
      return false;
    }
  }

  /**
   * Activate/deactivate platform credentials
   */
  async togglePlatformCredentials(connectorId, isActive) {
    try {
      const result = await query(
        `UPDATE airbyte_platform_credentials 
         SET is_active = $1, updated_at = CURRENT_TIMESTAMP 
         WHERE connector_id = $2 
         RETURNING id, connector_id, is_active, updated_at`,
        [isActive, connectorId]
      );

      if (!result.rows || result.rows.length === 0) {
        throw new Error('Credentials not found');
      }

      return result.rows[0];
    } catch (error) {
      console.error('Error toggling credentials:', error.message);
      throw new Error(`Failed to toggle credentials: ${error.message}`);
    }
  }
}

module.exports = new AirbytCredentialService();
