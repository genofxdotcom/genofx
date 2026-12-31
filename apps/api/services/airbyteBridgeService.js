/**
 * Airbyte Bridge Service
 * Wrapper around Airbyte API for connector management
 * Handles OAuth flows, connector initialization, and credential management
 */

const axios = require('axios');
const { query } = require('../config/db');
const encryptionService = require('./encryptionService');
const airbytConfig = require('../config/airbyte');
const { v4: uuidv4 } = require('uuid');

class AirbyteBridgeService {
  constructor() {
    this.config = airbytConfig.airbyte;
    this.client = axios.create({
      baseURL: this.config.baseUrl,
      timeout: this.config.timeout,
      headers: {
        'Content-Type': 'application/json'
      }
    });
    
    // Add API key if configured
    if (this.config.apiKey) {
      this.client.defaults.headers.common['Authorization'] = `Bearer ${this.config.apiKey}`;
    }
    
    this.connectorCache = new Map();
    this.cacheTTL = 3600000; // 1 hour
  }

  /**
   * List all available connectors from Airbyte catalog
   */
  async listAvailableConnectors() {
    try {
      // Check cache first
      const cacheKey = 'connectors_list';
      if (this.connectorCache.has(cacheKey)) {
        const cached = this.connectorCache.get(cacheKey);
        if (Date.now() - cached.timestamp < this.cacheTTL) {
          return cached.data;
        }
      }

      // Fetch from Airbyte API
      const response = await this.client.get('/api/v1/source_definitions/list', {
        data: { workspaceId: this.config.workspaceId }
      });

      const connectors = response.data.sourceDefinitions || [];
      
      // Cache the result
      this.connectorCache.set(cacheKey, {
        data: connectors,
        timestamp: Date.now()
      });

      return connectors;
    } catch (error) {
      console.error('Error listing Airbyte connectors:', error.message);
      throw new Error(`Failed to list connectors: ${error.message}`);
    }
  }

  /**
   * Get connector metadata by ID
   */
  async getConnectorMetadata(connectorId) {
    try {
      const response = await this.client.get(`/api/v1/source_definitions/get`, {
        data: { sourceDefinitionId: connectorId }
      });
      return response.data;
    } catch (error) {
      console.error(`Error getting connector metadata for ${connectorId}:`, error.message);
      throw new Error(`Failed to get connector metadata: ${error.message}`);
    }
  }

  /**
   * Test connection with given credentials
   */
  async testConnection(connectorId, credentials) {
    try {
      const response = await this.client.post('/api/v1/source_definitions/check_connection', {
        sourceDefinitionId: connectorId,
        connectionConfiguration: credentials
      });

      return {
        success: response.data.status === 'succeeded',
        message: response.data.message || 'Connection test completed'
      };
    } catch (error) {
      console.error(`Error testing connection for ${connectorId}:`, error.message);
      return {
        success: false,
        message: error.response?.data?.message || error.message
      };
    }
  }

  /**
   * Initialize connector for OAuth flow
   */
  async initializeConnector(connectorId, userId, redirectUri) {
    try {
      // Generate state token for OAuth
      const state = uuidv4();
      
      // Store state in database for validation
      await query(
        `INSERT INTO genofx_oauth_states (state, connector_id, user_id, redirect_uri, expires_at)
         VALUES ($1, $2, $3, $4, $5)`,
        [state, connectorId, userId, redirectUri, new Date(Date.now() + 10 * 60 * 1000)]
      );

      // Get connector metadata
      const metadata = await this.getConnectorMetadata(connectorId);

      return {
        state,
        connectorId,
        connectorName: metadata.name,
        authType: metadata.authSpecification?.auth_type || 'oauth2'
      };
    } catch (error) {
      console.error('Error initializing connector:', error.message);
      throw new Error(`Failed to initialize connector: ${error.message}`);
    }
  }

  /**
   * Handle OAuth callback
   */
  async handleCallback(connectorId, code, state, userId) {
    try {
      // Validate state token
      const stateResult = await query(
        `SELECT * FROM genofx_oauth_states 
         WHERE state = $1 AND connector_id = $2 AND user_id = $3 AND expires_at > NOW()`,
        [state, connectorId, userId]
      );

      if (!stateResult.rows || stateResult.rows.length === 0) {
        throw new Error('Invalid or expired state token');
      }

      // Exchange code for token (implementation depends on specific OAuth provider)
      // This is a placeholder - actual implementation would vary by connector
      const connection = {
        id: uuidv4(),
        connectorId,
        userId,
        code,
        createdAt: new Date()
      };

      // Store connection in database
      await query(
        `INSERT INTO genofx_connector_connections (id, connector_id, user_id, auth_code, created_at)
         VALUES ($1, $2, $3, $4, $5)`,
        [connection.id, connectorId, userId, code, connection.createdAt]
      );

      // Clean up state token
      await query(
        `DELETE FROM genofx_oauth_states WHERE state = $1`,
        [state]
      );

      return {
        success: true,
        connectionId: connection.id,
        message: 'Connection established successfully'
      };
    } catch (error) {
      console.error('Error handling OAuth callback:', error.message);
      throw new Error(`Failed to handle callback: ${error.message}`);
    }
  }

  /**
   * Execute connector action
   */
  async executeConnectorAction(connectorId, action, params) {
    try {
      // Get connector configuration
      const metadata = await this.getConnectorMetadata(connectorId);

      // Execute action via Airbyte API
      const response = await this.client.post('/api/v1/source_definitions/execute', {
        sourceDefinitionId: connectorId,
        action,
        parameters: params
      });

      return response.data;
    } catch (error) {
      console.error(`Error executing action on ${connectorId}:`, error.message);
      throw new Error(`Failed to execute action: ${error.message}`);
    }
  }

  /**
   * Get user's connector connections
   */
  async getUserConnections(userId) {
    try {
      const result = await query(
        `SELECT id, connector_id, created_at FROM genofx_connector_connections 
         WHERE user_id = $1 ORDER BY created_at DESC`,
        [userId]
      );
      return result.rows || [];
    } catch (error) {
      console.error('Error getting user connections:', error.message);
      throw new Error(`Failed to get connections: ${error.message}`);
    }
  }

  /**
   * Disconnect a connector
   */
  async disconnectConnector(connectionId, userId) {
    try {
      const result = await query(
        `DELETE FROM genofx_connector_connections 
         WHERE id = $1 AND user_id = $2 RETURNING id`,
        [connectionId, userId]
      );

      if (!result.rows || result.rows.length === 0) {
        throw new Error('Connection not found');
      }

      return { success: true, message: 'Connector disconnected' };
    } catch (error) {
      console.error('Error disconnecting connector:', error.message);
      throw new Error(`Failed to disconnect: ${error.message}`);
    }
  }

  /**
   * Clear connector cache
   */
  clearCache() {
    this.connectorCache.clear();
  }
}

module.exports = new AirbyteBridgeService();
