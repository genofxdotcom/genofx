/**
 * Airbyte Static Connector Service
 * 
 * Manages connectors as static data from Airbyte backend
 * - Retrieves 600+ connectors from Airbyte API
 * - Caches metadata for performance (1 hour TTL)
 * - Stores only credentials in database (not connector definitions)
 * - Provides backward compatibility with existing workflows
 * 
 * Validates: Requirements 2.1, 2.2, 2.3
 */

const axios = require('axios');
const { query } = require('../config/db');
const airbytConfig = require('../config/airbyte');
const { log } = require('../utils/logger');

class AirbytStaticConnectorService {
  constructor() {
    this.config = airbytConfig.airbyte;
    this.client = axios.create({
      baseURL: this.config.baseUrl,
      timeout: this.config.timeout || 30000,
      headers: {
        'Content-Type': 'application/json'
      }
    });

    if (this.config.apiKey) {
      this.client.defaults.headers.common['Authorization'] = `Bearer ${this.config.apiKey}`;
    }

    this.connectorCache = new Map();
    this.cacheTTL = 3600000; // 1 hour
  }

  /**
   * Get all available connectors from Airbyte backend
   * Returns 600+ connectors with metadata
   */
  async getAllConnectors() {
    try {
      const cacheKey = 'all_connectors';
      
      // Check cache first
      if (this.connectorCache.has(cacheKey)) {
        const cached = this.connectorCache.get(cacheKey);
        if (Date.now() - cached.timestamp < this.cacheTTL) {
          log.info('Returning cached connectors', { count: cached.data.length });
          return cached.data;
        }
      }

      log.info('Fetching connectors from Airbyte backend');

      // Fetch from Airbyte API
      const response = await this.client.get('/api/v1/source_definitions/list', {
        data: { workspaceId: this.config.workspaceId }
      });

      const connectors = (response.data.sourceDefinitions || []).map(connector => ({
        id: connector.sourceDefinitionId,
        name: connector.name,
        icon: connector.icon,
        description: connector.documentationUrl || '',
        category: this._categorizeConnector(connector.name),
        authType: connector.authSpecification?.auth_type || 'unknown',
        releaseStage: connector.releaseStage || 'alpha',
        supportLevel: connector.supportLevel || 'community',
        metadata: {
          documentationUrl: connector.documentationUrl,
          sourceDefinitionId: connector.sourceDefinitionId,
          dockerImageTag: connector.dockerImageTag,
          dockerRepository: connector.dockerRepository,
          releaseDate: connector.releaseDate
        }
      }));

      // Cache the result
      this.connectorCache.set(cacheKey, {
        data: connectors,
        timestamp: Date.now()
      });

      log.info('Fetched connectors from Airbyte', { count: connectors.length });

      // Store in cache table for persistence
      await this._updateMetadataCache(connectors);

      return connectors;
    } catch (error) {
      log.error('Error fetching connectors from Airbyte', { error: error.message });
      
      // Fallback to database cache if Airbyte is unavailable
      return await this._getConnectorsFromCache();
    }
  }

  /**
   * Get connector by ID
   */
  async getConnectorById(connectorId) {
    try {
      const connectors = await this.getAllConnectors();
      const connector = connectors.find(c => c.id === connectorId);
      
      if (!connector) {
        throw new Error(`Connector not found: ${connectorId}`);
      }

      return connector;
    } catch (error) {
      log.error('Error getting connector by ID', { connectorId, error: error.message });
      throw error;
    }
  }

  /**
   * Get connectors by category
   */
  async getConnectorsByCategory(category) {
    try {
      const connectors = await this.getAllConnectors();
      return connectors.filter(c => c.category === category);
    } catch (error) {
      log.error('Error getting connectors by category', { category, error: error.message });
      throw error;
    }
  }

  /**
   * Search connectors by name or description
   */
  async searchConnectors(query) {
    try {
      const connectors = await this.getAllConnectors();
      const lowerQuery = query.toLowerCase();
      
      return connectors.filter(c => 
        c.name.toLowerCase().includes(lowerQuery) ||
        c.description.toLowerCase().includes(lowerQuery)
      );
    } catch (error) {
      log.error('Error searching connectors', { query, error: error.message });
      throw error;
    }
  }

  /**
   * Get connector credentials for a workspace
   */
  async getConnectorCredentials(connectorId, workspaceId) {
    try {
      const result = await query(
        `SELECT id, connector_id, credentials, encrypted, created_at, updated_at
         FROM airbyte_user_credentials
         WHERE connector_id = $1 AND workspace_id = $2 AND deleted_at IS NULL`,
        [connectorId, workspaceId]
      );

      return result.rows || [];
    } catch (error) {
      log.error('Error getting connector credentials', { connectorId, workspaceId, error: error.message });
      throw error;
    }
  }

  /**
   * Store connector credentials (encrypted)
   */
  async storeConnectorCredentials(connectorId, workspaceId, credentials, userId) {
    try {
      const encryptionService = require('./encryptionService');
      const encrypted = encryptionService.encrypt(JSON.stringify(credentials));

      const result = await query(
        `INSERT INTO airbyte_user_credentials 
         (connector_id, workspace_id, user_id, credentials, encrypted, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, NOW(), NOW())
         RETURNING id, connector_id, workspace_id, created_at`,
        [connectorId, workspaceId, userId, JSON.stringify(credentials), encrypted]
      );

      log.info('Stored connector credentials', { connectorId, workspaceId });
      return result.rows[0];
    } catch (error) {
      log.error('Error storing connector credentials', { connectorId, workspaceId, error: error.message });
      throw error;
    }
  }

  /**
   * Update connector metadata cache
   */
  async _updateMetadataCache(connectors) {
    try {
      for (const connector of connectors) {
        await query(
          `INSERT INTO airbyte_connector_metadata_cache 
           (connector_id, connector_name, metadata, cached_at, expires_at)
           VALUES ($1, $2, $3, NOW(), NOW() + INTERVAL '1 hour')
           ON CONFLICT (connector_id) DO UPDATE SET
           metadata = $3, cached_at = NOW(), expires_at = NOW() + INTERVAL '1 hour'`,
          [connector.id, connector.name, JSON.stringify(connector.metadata)]
        );
      }
    } catch (error) {
      log.warn('Error updating metadata cache', { error: error.message });
      // Don't throw - caching is optional
    }
  }

  /**
   * Get connectors from database cache (fallback)
   */
  async _getConnectorsFromCache() {
    try {
      const result = await query(
        `SELECT connector_id as id, connector_name as name, metadata
         FROM airbyte_connector_metadata_cache
         WHERE expires_at > NOW()
         ORDER BY connector_name`
      );

      return result.rows.map(row => ({
        id: row.id,
        name: row.name,
        ...row.metadata
      })) || [];
    } catch (error) {
      log.error('Error getting connectors from cache', { error: error.message });
      return [];
    }
  }

  /**
   * Categorize connector based on name
   */
  _categorizeConnector(name) {
    const lowerName = name.toLowerCase();

    if (lowerName.includes('slack') || lowerName.includes('discord') || lowerName.includes('telegram')) {
      return 'Communication';
    }
    if (lowerName.includes('github') || lowerName.includes('gitlab') || lowerName.includes('bitbucket')) {
      return 'Developer';
    }
    if (lowerName.includes('salesforce') || lowerName.includes('hubspot') || lowerName.includes('pipedrive')) {
      return 'CRM';
    }
    if (lowerName.includes('stripe') || lowerName.includes('paypal') || lowerName.includes('square')) {
      return 'Finance';
    }
    if (lowerName.includes('google') || lowerName.includes('microsoft') || lowerName.includes('notion')) {
      return 'Productivity';
    }
    if (lowerName.includes('database') || lowerName.includes('postgres') || lowerName.includes('mysql')) {
      return 'Database';
    }

    return 'Other';
  }

  /**
   * Clear cache
   */
  clearCache() {
    this.connectorCache.clear();
    log.info('Cleared connector cache');
  }

  /**
   * Get cache statistics
   */
  getCacheStats() {
    return {
      size: this.connectorCache.size,
      ttl: this.cacheTTL,
      entries: Array.from(this.connectorCache.keys())
    };
  }
}

module.exports = new AirbytStaticConnectorService();
