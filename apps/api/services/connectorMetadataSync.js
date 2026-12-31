/**
 * Connector Metadata Sync Service
 * Syncs 600+ Airbyte connectors metadata to database
 * Handles icon downloads and S3 storage
 * Implements daily sync scheduling
 * 
 * Validates: Requirements 9.1, 9.2, 9.3, 9.4, 9.5, 9.6
 */

const axios = require('axios');
const cron = require('node-cron');
const { query } = require('../config/db');
const s3Service = require('./s3Service');
const airbyteBridgeService = require('./airbyteBridgeService');
const { v4: uuidv4 } = require('uuid');

class ConnectorMetadataSync {
  constructor() {
    this.syncInProgress = false;
    this.lastSyncTime = null;
    this.lastSyncStatus = 'idle';
    this.syncSchedule = null;
    this.retryAttempts = 3;
    this.retryDelay = 1000; // 1 second
  }

  /**
   * Start daily sync job
   * Runs at 2 AM UTC every day
   */
  startDailySync() {
    if (this.syncSchedule) {
      console.log('Sync job already running');
      return;
    }

    // Schedule daily sync at 2 AM UTC
    this.syncSchedule = cron.schedule('0 2 * * *', async () => {
      console.log('Starting scheduled connector metadata sync...');
      try {
        await this.syncConnectorMetadata();
      } catch (error) {
        console.error('Scheduled sync failed:', error.message);
        this.lastSyncStatus = 'error';
      }
    });

    console.log('Connector metadata sync scheduled for 2 AM UTC daily');
  }

  /**
   * Stop daily sync job
   */
  stopDailySync() {
    if (this.syncSchedule) {
      this.syncSchedule.stop();
      this.syncSchedule = null;
      console.log('Connector metadata sync stopped');
    }
  }

  /**
   * Get current sync status
   */
  getSyncStatus() {
    return {
      inProgress: this.syncInProgress,
      lastSyncTime: this.lastSyncTime,
      status: this.lastSyncStatus
    };
  }

  /**
   * Main sync method - fetches, parses, and stores connector metadata
   */
  async syncConnectorMetadata() {
    if (this.syncInProgress) {
      console.log('Sync already in progress, skipping...');
      return;
    }

    this.syncInProgress = true;
    this.lastSyncStatus = 'in_progress';
    const startTime = Date.now();

    try {
      console.log('Fetching connector list from Airbyte...');
      const rawConnectors = await this.fetchFromAirbyte();
      console.log(`Fetched ${rawConnectors.length} connectors from Airbyte`);

      console.log('Parsing connector metadata...');
      const parsedConnectors = await this.parseMetadata(rawConnectors);
      console.log(`Parsed ${parsedConnectors.length} connectors`);

      console.log('Storing connector metadata in database...');
      const stored = await this.storeMetadata(parsedConnectors);
      console.log(`Stored ${stored} connectors in database`);

      const duration = Date.now() - startTime;
      this.lastSyncTime = new Date();
      this.lastSyncStatus = 'success';

      console.log(`Connector metadata sync completed successfully in ${duration}ms`);
      return {
        success: true,
        connectorCount: stored,
        duration,
        timestamp: this.lastSyncTime
      };
    } catch (error) {
      console.error('Connector metadata sync failed:', error.message);
      this.lastSyncStatus = 'error';
      throw error;
    } finally {
      this.syncInProgress = false;
    }
  }

  /**
   * Fetch connector list from Airbyte API
   * Implements retry logic with exponential backoff
   */
  async fetchFromAirbyte() {
    let lastError;

    for (let attempt = 0; attempt < this.retryAttempts; attempt++) {
      try {
        const connectors = await airbyteBridgeService.listAvailableConnectors();
        if (!Array.isArray(connectors)) {
          throw new Error('Invalid response format from Airbyte API');
        }
        return connectors;
      } catch (error) {
        lastError = error;
        console.warn(`Attempt ${attempt + 1}/${this.retryAttempts} failed:`, error.message);

        if (attempt < this.retryAttempts - 1) {
          const delay = this.retryDelay * Math.pow(2, attempt);
          console.log(`Retrying in ${delay}ms...`);
          await new Promise(resolve => setTimeout(resolve, delay));
        }
      }
    }

    throw new Error(`Failed to fetch connectors after ${this.retryAttempts} attempts: ${lastError.message}`);
  }

  /**
   * Parse and normalize connector metadata
   * Extracts relevant fields and prepares for storage
   */
  async parseMetadata(rawConnectors) {
    const parsed = [];

    for (const connector of rawConnectors) {
      try {
        const normalized = {
          id: connector.sourceDefinitionId || connector.destinationDefinitionId || uuidv4(),
          name: connector.name || 'Unknown',
          description: connector.description || '',
          category: this.extractCategory(connector),
          type: connector.sourceDefinitionId ? 'source' : 'destination',
          icon_url: connector.iconUrl || null,
          auth_methods: this.extractAuthMethods(connector),
          required_fields: this.extractRequiredFields(connector),
          documentation_url: connector.documentationUrl || null,
          airbyte_connector_id: connector.sourceDefinitionId || connector.destinationDefinitionId,
          version: connector.dockerImageTag || '1.0.0',
          is_active: connector.releaseStage !== 'alpha' && connector.releaseStage !== 'deprecated'
        };

        parsed.push(normalized);
      } catch (error) {
        console.warn(`Failed to parse connector ${connector.name}:`, error.message);
      }
    }

    return parsed;
  }

  /**
   * Extract category from connector metadata
   * @private
   */
  extractCategory(connector) {
    const categories = {
      'stripe': 'Payment',
      'salesforce': 'CRM',
      'hubspot': 'CRM',
      'postgres': 'Database',
      'mysql': 'Database',
      'mongodb': 'Database',
      'snowflake': 'Data Warehouse',
      'bigquery': 'Data Warehouse',
      'redshift': 'Data Warehouse',
      'google_analytics': 'Analytics',
      'mixpanel': 'Analytics',
      'amplitude': 'Analytics',
      'slack': 'Communication',
      'github': 'Development',
      'gitlab': 'Development',
      'jira': 'Project Management',
      'asana': 'Project Management',
      'notion': 'Productivity',
      'airtable': 'Productivity'
    };

    const connectorId = (connector.sourceDefinitionId || connector.destinationDefinitionId || '').toLowerCase();
    for (const [key, category] of Object.entries(categories)) {
      if (connectorId.includes(key)) {
        return category;
      }
    }

    return 'Other';
  }

  /**
   * Extract authentication methods from connector metadata
   * @private
   */
  extractAuthMethods(connector) {
    const authMethods = [];

    if (connector.authSpecification) {
      if (connector.authSpecification.auth_type === 'oauth2') {
        authMethods.push('oauth');
      }
      if (connector.authSpecification.auth_type === 'api_key') {
        authMethods.push('api_key');
      }
    }

    // Default to api_key if no auth spec
    if (authMethods.length === 0) {
      authMethods.push('api_key');
    }

    return authMethods;
  }

  /**
   * Extract required fields from connector metadata
   * @private
   */
  extractRequiredFields(connector) {
    const fields = [];

    if (connector.connectionSpecification && connector.connectionSpecification.properties) {
      const properties = connector.connectionSpecification.properties;
      const required = connector.connectionSpecification.required || [];

      for (const [key, value] of Object.entries(properties)) {
        fields.push({
          name: key,
          type: value.type || 'string',
          description: value.description || '',
          required: required.includes(key),
          default: value.default || null
        });
      }
    }

    return fields;
  }

  /**
   * Store connector metadata in database
   * Creates or updates connector records
   */
  async storeMetadata(connectors) {
    let stored = 0;

    for (const connector of connectors) {
      try {
        // Download and store icon if available
        let iconUrl = connector.icon_url;
        if (connector.icon_url) {
          try {
            iconUrl = await this.downloadIcon(connector.icon_url, connector.id);
          } catch (error) {
            console.warn(`Failed to download icon for ${connector.name}:`, error.message);
            // Continue without icon
          }
        }

        // Store in database
        await query(
          `INSERT INTO connector_metadata 
           (id, name, description, icon_url, category, type, auth_methods, required_fields, 
            documentation_url, airbyte_connector_id, version, is_active, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, NOW(), NOW())
           ON CONFLICT (id) DO UPDATE SET
           name = EXCLUDED.name,
           description = EXCLUDED.description,
           icon_url = EXCLUDED.icon_url,
           category = EXCLUDED.category,
           type = EXCLUDED.type,
           auth_methods = EXCLUDED.auth_methods,
           required_fields = EXCLUDED.required_fields,
           documentation_url = EXCLUDED.documentation_url,
           version = EXCLUDED.version,
           is_active = EXCLUDED.is_active,
           updated_at = NOW()`,
          [
            connector.id,
            connector.name,
            connector.description,
            iconUrl,
            connector.category,
            connector.type,
            JSON.stringify(connector.auth_methods),
            JSON.stringify(connector.required_fields),
            connector.documentation_url,
            connector.airbyte_connector_id,
            connector.version,
            connector.is_active
          ]
        );

        stored++;
      } catch (error) {
        console.error(`Failed to store connector ${connector.name}:`, error.message);
      }
    }

    return stored;
  }

  /**
   * Update existing connector metadata
   */
  async updateMetadata(connectorId, metadata) {
    try {
      const result = await query(
        `UPDATE connector_metadata 
         SET name = COALESCE($2, name),
             description = COALESCE($3, description),
             icon_url = COALESCE($4, icon_url),
             category = COALESCE($5, category),
             type = COALESCE($6, type),
             auth_methods = COALESCE($7, auth_methods),
             required_fields = COALESCE($8, required_fields),
             documentation_url = COALESCE($9, documentation_url),
             version = COALESCE($10, version),
             is_active = COALESCE($11, is_active),
             updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [
          connectorId,
          metadata.name,
          metadata.description,
          metadata.icon_url,
          metadata.category,
          metadata.type,
          metadata.auth_methods ? JSON.stringify(metadata.auth_methods) : null,
          metadata.required_fields ? JSON.stringify(metadata.required_fields) : null,
          metadata.documentation_url,
          metadata.version,
          metadata.is_active
        ]
      );

      if (!result.rows || result.rows.length === 0) {
        throw new Error('Connector not found');
      }

      return result.rows[0];
    } catch (error) {
      console.error(`Failed to update connector ${connectorId}:`, error.message);
      throw error;
    }
  }

  /**
   * Download connector icon and store in S3
   */
  async downloadIcon(iconUrl, connectorId) {
    try {
      // Download icon
      const response = await axios.get(iconUrl, {
        responseType: 'arraybuffer',
        timeout: 10000
      });

      const iconBuffer = Buffer.from(response.data);
      const fileName = `connector-icons/${connectorId}.png`;

      // Upload to S3
      const s3Url = await s3Service.uploadFile(
        fileName,
        iconBuffer,
        response.headers['content-type'] || 'image/png'
      );

      console.log(`Icon stored for ${connectorId}: ${s3Url}`);
      return s3Url;
    } catch (error) {
      console.error(`Failed to download icon from ${iconUrl}:`, error.message);
      throw error;
    }
  }

  /**
   * Get connector metadata by ID
   */
  async getConnectorMetadata(connectorId) {
    try {
      const result = await query(
        `SELECT * FROM connector_metadata WHERE id = $1`,
        [connectorId]
      );

      if (!result.rows || result.rows.length === 0) {
        throw new Error('Connector not found');
      }

      return result.rows[0];
    } catch (error) {
      console.error(`Failed to get connector metadata for ${connectorId}:`, error.message);
      throw error;
    }
  }

  /**
   * List all connector metadata with optional filtering
   */
  async listConnectorMetadata(filters = {}) {
    try {
      let query_str = 'SELECT * FROM connector_metadata WHERE is_active = true';
      const params = [];

      if (filters.category) {
        query_str += ` AND category = $${params.length + 1}`;
        params.push(filters.category);
      }

      if (filters.type) {
        query_str += ` AND type = $${params.length + 1}`;
        params.push(filters.type);
      }

      if (filters.search) {
        query_str += ` AND (name ILIKE $${params.length + 1} OR description ILIKE $${params.length + 1})`;
        params.push(`%${filters.search}%`);
        params.push(`%${filters.search}%`);
      }

      query_str += ' ORDER BY name ASC';

      if (filters.limit) {
        query_str += ` LIMIT $${params.length + 1}`;
        params.push(filters.limit);
      }

      if (filters.offset) {
        query_str += ` OFFSET $${params.length + 1}`;
        params.push(filters.offset);
      }

      const result = await query(query_str, params);
      return result.rows || [];
    } catch (error) {
      console.error('Failed to list connector metadata:', error.message);
      throw error;
    }
  }

  /**
   * Get sync statistics
   */
  async getSyncStats() {
    try {
      const result = await query(
        `SELECT 
         COUNT(*) as total_connectors,
         COUNT(CASE WHEN is_active = true THEN 1 END) as active_connectors,
         COUNT(CASE WHEN icon_url IS NOT NULL THEN 1 END) as connectors_with_icons,
         MAX(updated_at) as last_updated
         FROM connector_metadata`
      );

      return result.rows[0];
    } catch (error) {
      console.error('Failed to get sync stats:', error.message);
      throw error;
    }
  }
}

module.exports = new ConnectorMetadataSync();
