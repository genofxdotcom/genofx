/**
 * Airbyte API Client
 * Integrates with Airbyte API to fetch connector metadata and icons
 * Requirements: 9.1, 9.2, 9.3, 9.4, 9.5, 9.6
 */

const axios = require('axios');
const NodeCache = require('node-cache');

class AirbyteClient {
  constructor(baseUrl = process.env.AIRBYTE_API_URL || 'https://api.airbyte.com') {
    this.baseUrl = baseUrl;
    this.cache = new NodeCache({ stdTTL: 86400 }); // 24 hour cache
    this.client = axios.create({
      baseURL: this.baseUrl,
      timeout: 30000,
      headers: {
        'Content-Type': 'application/json',
      },
    });
  }

  /**
   * Get all available connectors from Airbyte
   * @returns {Promise<Array>} Array of connectors
   */
  async getConnectors() {
    const cacheKey = 'airbyte_connectors';
    const cached = this.cache.get(cacheKey);

    if (cached) {
      return cached;
    }

    try {
      const response = await this.client.get('/v1/connectors');

      if (!response.data || !response.data.connectors) {
        throw new Error('Invalid response from Airbyte API');
      }

      const connectors = response.data.connectors;
      this.cache.set(cacheKey, connectors);

      return connectors;
    } catch (error) {
      throw new Error(`Failed to fetch connectors from Airbyte: ${error.message}`);
    }
  }

  /**
   * Get metadata for a specific connector
   * @param {string} connectorId - The connector ID
   * @returns {Promise<Object>} Connector metadata
   */
  async getConnectorMetadata(connectorId) {
    if (!connectorId) {
      throw new Error('Connector ID is required');
    }

    const cacheKey = `airbyte_connector_${connectorId}`;
    const cached = this.cache.get(cacheKey);

    if (cached) {
      return cached;
    }

    try {
      const response = await this.client.get(`/v1/connectors/${connectorId}`);

      if (!response.data) {
        throw new Error('Invalid response from Airbyte API');
      }

      const metadata = response.data;
      this.cache.set(cacheKey, metadata);

      return metadata;
    } catch (error) {
      throw new Error(`Failed to fetch connector metadata: ${error.message}`);
    }
  }

  /**
   * Parse connector metadata into standard format
   * @param {Object} airbyteConnector - Airbyte connector object
   * @returns {Object} Parsed metadata
   */
  parseMetadata(airbyteConnector) {
    if (!airbyteConnector) {
      throw new Error('Connector object is required');
    }

    return {
      id: airbyteConnector.connectorId || airbyteConnector.id,
      name: airbyteConnector.name || '',
      description: airbyteConnector.description || '',
      iconUrl: airbyteConnector.iconUrl || airbyteConnector.icon || '',
      category: this.categorizeConnector(airbyteConnector),
      type: airbyteConnector.type || 'source',
      authMethods: this.extractAuthMethods(airbyteConnector),
      requiredFields: this.extractRequiredFields(airbyteConnector),
      documentationUrl: airbyteConnector.documentationUrl || '',
      airbyteConnectorId: airbyteConnector.connectorId || airbyteConnector.id,
      version: airbyteConnector.version || '1.0.0',
      isActive: airbyteConnector.isActive !== false,
    };
  }

  /**
   * Categorize connector based on name and metadata
   * @param {Object} connector - Connector object
   * @returns {string} Category
   */
  categorizeConnector(connector) {
    const name = (connector.name || '').toLowerCase();

    if (name.includes('salesforce') || name.includes('crm')) {
      return 'CRM';
    }

    if (
      name.includes('postgres') ||
      name.includes('mysql') ||
      name.includes('mongodb') ||
      name.includes('database')
    ) {
      return 'Database';
    }

    if (
      name.includes('google') ||
      name.includes('analytics') ||
      name.includes('bigquery')
    ) {
      return 'Analytics';
    }

    if (name.includes('stripe') || name.includes('payment')) {
      return 'Payment';
    }

    if (name.includes('slack') || name.includes('email') || name.includes('communication')) {
      return 'Communication';
    }

    if (name.includes('s3') || name.includes('storage') || name.includes('cloud')) {
      return 'Storage';
    }

    return 'Other';
  }

  /**
   * Extract authentication methods from connector
   * @param {Object} connector - Connector object
   * @returns {Array} Array of auth methods
   */
  extractAuthMethods(connector) {
    const authMethods = [];

    if (connector.authMethods) {
      if (Array.isArray(connector.authMethods)) {
        return connector.authMethods;
      }

      if (typeof connector.authMethods === 'string') {
        try {
          return JSON.parse(connector.authMethods);
        } catch (e) {
          // Continue with default detection
        }
      }
    }

    // Default detection based on connector type
    const name = (connector.name || '').toLowerCase();

    if (name.includes('oauth')) {
      authMethods.push('oauth');
    }

    if (name.includes('api')) {
      authMethods.push('api_key');
    }

    if (name.includes('database') || name.includes('postgres') || name.includes('mysql')) {
      authMethods.push('connection_string');
    }

    if (authMethods.length === 0) {
      authMethods.push('api_key');
    }

    return authMethods;
  }

  /**
   * Extract required fields from connector
   * @param {Object} connector - Connector object
   * @returns {Array} Array of required fields
   */
  extractRequiredFields(connector) {
    const fields = [];

    if (connector.requiredFields) {
      if (Array.isArray(connector.requiredFields)) {
        return connector.requiredFields;
      }

      if (typeof connector.requiredFields === 'string') {
        try {
          return JSON.parse(connector.requiredFields);
        } catch (e) {
          // Continue with default
        }
      }
    }

    // Default required fields based on auth method
    const authMethods = this.extractAuthMethods(connector);

    if (authMethods.includes('oauth')) {
      fields.push({
        name: 'client_id',
        type: 'string',
        required: true,
        description: 'OAuth Client ID',
      });
      fields.push({
        name: 'client_secret',
        type: 'string',
        required: true,
        description: 'OAuth Client Secret',
      });
    }

    if (authMethods.includes('api_key')) {
      fields.push({
        name: 'api_key',
        type: 'string',
        required: true,
        description: 'API Key',
      });
    }

    if (authMethods.includes('connection_string')) {
      fields.push({
        name: 'connection_string',
        type: 'string',
        required: true,
        description: 'Database Connection String',
      });
    }

    return fields;
  }

  /**
   * Download connector icon
   * @param {string} iconUrl - Icon URL
   * @returns {Promise<Buffer>} Icon data
   */
  async downloadIcon(iconUrl) {
    if (!iconUrl) {
      throw new Error('Icon URL is required');
    }

    try {
      const response = await axios.get(iconUrl, {
        responseType: 'arraybuffer',
        timeout: 10000,
      });

      return response.data;
    } catch (error) {
      throw new Error(`Failed to download icon: ${error.message}`);
    }
  }

  /**
   * Search connectors by name or description
   * @param {string} query - Search query
   * @returns {Promise<Array>} Matching connectors
   */
  async searchConnectors(query) {
    if (!query) {
      throw new Error('Search query is required');
    }

    try {
      const connectors = await this.getConnectors();
      const lowerQuery = query.toLowerCase();

      return connectors.filter(
        (connector) =>
          (connector.name && connector.name.toLowerCase().includes(lowerQuery)) ||
          (connector.description && connector.description.toLowerCase().includes(lowerQuery))
      );
    } catch (error) {
      throw new Error(`Failed to search connectors: ${error.message}`);
    }
  }

  /**
   * Get connectors by category
   * @param {string} category - Category name
   * @returns {Promise<Array>} Connectors in category
   */
  async getConnectorsByCategory(category) {
    if (!category) {
      throw new Error('Category is required');
    }

    try {
      const connectors = await this.getConnectors();

      return connectors.filter(
        (connector) => this.categorizeConnector(connector).toLowerCase() === category.toLowerCase()
      );
    } catch (error) {
      throw new Error(`Failed to get connectors by category: ${error.message}`);
    }
  }

  /**
   * Get connectors by type
   * @param {string} type - Connector type (source, destination, transform)
   * @returns {Promise<Array>} Connectors of type
   */
  async getConnectorsByType(type) {
    if (!type) {
      throw new Error('Type is required');
    }

    try {
      const connectors = await this.getConnectors();

      return connectors.filter((connector) => (connector.type || 'source') === type);
    } catch (error) {
      throw new Error(`Failed to get connectors by type: ${error.message}`);
    }
  }

  /**
   * Clear cache
   */
  clearCache() {
    this.cache.flushAll();
  }

  /**
   * Get cache statistics
   * @returns {Object} Cache stats
   */
  getCacheStats() {
    return this.cache.getStats();
  }
}

module.exports = AirbyteClient;
