/**
 * Metadata Sync Job Service
 * Syncs connector metadata from Airbyte API to database
 * Requirements: 9.1, 9.2, 9.3, 9.4, 9.5, 9.6
 */

const db = require('../config/database');
const AirbyteClient = require('./airbyteClient');
const AWS = require('aws-sdk');

class MetadataSyncJob {
  constructor(config = {}) {
    this.airbyteClient = new AirbyteClient(config.airbyteBaseUrl);
    this.s3Client = new AWS.S3({
      accessKeyId: process.env.AWS_ACCESS_KEY_ID,
      secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
      region: process.env.AWS_REGION || 'us-east-1',
    });
    this.s3Bucket = config.s3Bucket || process.env.S3_BUCKET || 'genofx-connectors';
    this.syncInterval = config.syncInterval || 86400000; // 24 hours
    this.isRunning = false;
  }

  /**
   * Start periodic sync job
   */
  startPeriodicSync() {
    if (this.isRunning) {
      console.log('Metadata sync job is already running');
      return;
    }

    this.isRunning = true;
    console.log('Starting metadata sync job');

    // Run immediately
    this.sync();

    // Schedule periodic sync
    this.syncTimer = setInterval(() => {
      this.sync();
    }, this.syncInterval);
  }

  /**
   * Stop periodic sync job
   */
  stopPeriodicSync() {
    if (this.syncTimer) {
      clearInterval(this.syncTimer);
      this.syncTimer = null;
    }

    this.isRunning = false;
    console.log('Metadata sync job stopped');
  }

  /**
   * Run metadata sync
   * @returns {Promise<Object>} Sync result
   */
  async sync() {
    const startTime = Date.now();

    try {
      console.log('Starting metadata sync...');

      // Fetch connectors from Airbyte
      const connectors = await this.airbyteClient.getConnectors();

      if (!connectors || connectors.length === 0) {
        throw new Error('No connectors returned from Airbyte');
      }

      console.log(`Fetched ${connectors.length} connectors from Airbyte`);

      // Sync each connector
      let successCount = 0;
      let errorCount = 0;
      const errors = [];

      for (const connector of connectors) {
        try {
          await this.syncConnector(connector);
          successCount++;
        } catch (error) {
          errorCount++;
          errors.push({
            connectorId: connector.connectorId || connector.id,
            error: error.message,
          });
          console.error(`Failed to sync connector ${connector.id}:`, error.message);
        }
      }

      const duration = Date.now() - startTime;

      const result = {
        success: true,
        timestamp: new Date(),
        duration,
        totalConnectors: connectors.length,
        successCount,
        errorCount,
        errors: errors.length > 0 ? errors : undefined,
      };

      // Log sync result
      await this.logSyncResult(result);

      console.log(`Metadata sync completed: ${successCount} succeeded, ${errorCount} failed`);

      return result;
    } catch (error) {
      const duration = Date.now() - startTime;

      const result = {
        success: false,
        timestamp: new Date(),
        duration,
        error: error.message,
      };

      // Log sync result
      await this.logSyncResult(result);

      console.error('Metadata sync failed:', error.message);

      return result;
    }
  }

  /**
   * Sync a single connector
   * @param {Object} connector - Connector object
   * @returns {Promise<void>}
   */
  async syncConnector(connector) {
    if (!connector) {
      throw new Error('Connector is required');
    }

    const connectorId = connector.connectorId || connector.id;

    if (!connectorId) {
      throw new Error('Connector ID is required');
    }

    try {
      // Parse metadata
      const metadata = this.airbyteClient.parseMetadata(connector);

      // Download and upload icon if available
      let iconUrl = metadata.iconUrl;

      if (metadata.iconUrl) {
        try {
          iconUrl = await this.uploadIcon(connectorId, metadata.iconUrl);
        } catch (error) {
          console.warn(`Failed to upload icon for ${connectorId}:`, error.message);
          // Continue without icon
        }
      }

      // Check if connector exists
      const existingResult = await db.query(
        'SELECT * FROM connector_metadata WHERE id = $1',
        [connectorId]
      );

      if (existingResult.rows.length > 0) {
        // Update existing connector
        await db.query(
          `UPDATE connector_metadata 
           SET name = $1, description = $2, icon_url = $3, category = $4, type = $5,
               auth_methods = $6, required_fields = $7, documentation_url = $8,
               version = $9, is_active = $10, updated_at = NOW()
           WHERE id = $11`,
          [
            metadata.name,
            metadata.description,
            iconUrl,
            metadata.category,
            metadata.type,
            JSON.stringify(metadata.authMethods),
            JSON.stringify(metadata.requiredFields),
            metadata.documentationUrl,
            metadata.version,
            metadata.isActive,
            connectorId,
          ]
        );
      } else {
        // Insert new connector
        await db.query(
          `INSERT INTO connector_metadata 
           (id, name, description, icon_url, category, type, auth_methods, required_fields,
            documentation_url, airbyte_connector_id, version, is_active, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, NOW(), NOW())`,
          [
            connectorId,
            metadata.name,
            metadata.description,
            iconUrl,
            metadata.category,
            metadata.type,
            JSON.stringify(metadata.authMethods),
            JSON.stringify(metadata.requiredFields),
            metadata.documentationUrl,
            metadata.airbyteConnectorId,
            metadata.version,
            metadata.isActive,
          ]
        );
      }
    } catch (error) {
      throw new Error(`Failed to sync connector ${connectorId}: ${error.message}`);
    }
  }

  /**
   * Upload connector icon to S3
   * @param {string} connectorId - Connector ID
   * @param {string} iconUrl - Icon URL
   * @returns {Promise<string>} S3 URL
   */
  async uploadIcon(connectorId, iconUrl) {
    if (!connectorId || !iconUrl) {
      throw new Error('Connector ID and icon URL are required');
    }

    try {
      // Download icon
      const iconData = await this.airbyteClient.downloadIcon(iconUrl);

      // Upload to S3
      const key = `connectors/${connectorId}/icon.png`;

      await this.s3Client
        .putObject({
          Bucket: this.s3Bucket,
          Key: key,
          Body: iconData,
          ContentType: 'image/png',
          CacheControl: 'max-age=31536000', // 1 year
        })
        .promise();

      // Return S3 URL
      return `https://${this.s3Bucket}.s3.amazonaws.com/${key}`;
    } catch (error) {
      throw new Error(`Failed to upload icon: ${error.message}`);
    }
  }

  /**
   * Log sync result
   * @param {Object} result - Sync result
   * @returns {Promise<void>}
   */
  async logSyncResult(result) {
    try {
      await db.query(
        `INSERT INTO connector_metadata_sync_logs 
         (timestamp, success, total_connectors, success_count, error_count, duration, error_message)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          result.timestamp,
          result.success,
          result.totalConnectors || null,
          result.successCount || null,
          result.errorCount || null,
          result.duration,
          result.error || null,
        ]
      );
    } catch (error) {
      console.error('Failed to log sync result:', error.message);
    }
  }

  /**
   * Get sync statistics
   * @returns {Promise<Object>} Statistics
   */
  async getStatistics() {
    try {
      const connectorCountResult = await db.query(
        'SELECT COUNT(*) as count FROM connector_metadata WHERE is_active = true'
      );

      const lastSyncResult = await db.query(
        `SELECT * FROM connector_metadata_sync_logs 
         ORDER BY timestamp DESC LIMIT 1`
      );

      const successRateResult = await db.query(
        `SELECT 
           COUNT(*) as total,
           SUM(CASE WHEN success = true THEN 1 ELSE 0 END) as successful
         FROM connector_metadata_sync_logs
         WHERE timestamp > NOW() - INTERVAL '30 days'`
      );

      return {
        activeConnectors: parseInt(connectorCountResult.rows[0].count, 10),
        lastSync: lastSyncResult.rows.length > 0 ? lastSyncResult.rows[0] : null,
        successRate:
          successRateResult.rows[0].total > 0
            ? (
                (parseInt(successRateResult.rows[0].successful, 10) /
                  parseInt(successRateResult.rows[0].total, 10)) *
                100
              ).toFixed(2)
            : 0,
      };
    } catch (error) {
      throw new Error(`Failed to get statistics: ${error.message}`);
    }
  }
}

module.exports = MetadataSyncJob;
