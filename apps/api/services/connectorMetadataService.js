/**
 * Connector Metadata Service
 * Manages caching and retrieval of Airbyte connector metadata
 * Ensures all connector info comes from Airbyte backend (static)
 * 
 * Validates: Requirements 2.1, 2.8
 */

const { query } = require('../config/db');
const airbyteBridgeService = require('./airbyteBridgeService');

class ConnectorMetadataService {
  constructor() {
    this.cacheTTL = 3600000; // 1 hour in milliseconds
  }

  /**
   * Get connector metadata from cache or Airbyte
   * @param {string} connectorId - Airbyte connector ID
   * @returns {Promise<Object>} Connector metadata
   */
  async getConnectorMetadata(connectorId) {
    try {
      // Check cache first
      const cached = await this.getCachedMetadata(connectorId);
      if (cached) {
        return cached;
      }

      // Fetch from Airbyte
      const metadata = await airbyteBridgeService.getConnectorMetadata(connectorId);

      // Cache the result
      await this.cacheMetadata(connectorId, metadata);

      return metadata;
    } catch (error) {
      console.error(`Error getting connector metadata for ${connectorId}:`, error.message);
      throw new Error(`Failed to get connector metadata: ${error.message}`);
    }
  }

  /**
   * Get all available connectors from Airbyte
   * @returns {Promise<Array>} List of all connectors
   */
  async getAllConnectors() {
    try {
      const connectors = await airbyteBridgeService.listAvailableConnectors();
      return connectors;
    } catch (error) {
      console.error('Error getting all connectors:', error.message);
      throw new Error(`Failed to get connectors: ${error.message}`);
    }
  }

  /**
   * Get cached metadata for a connector
   * @private
   */
  async getCachedMetadata(connectorId) {
    try {
      const result = await query(
        `SELECT metadata FROM airbyte_connector_metadata_cache 
         WHERE connector_id = $1 AND expires_at > NOW()`,
        [connectorId]
      );

      if (result.rows && result.rows.length > 0) {
        return result.rows[0].metadata;
      }

      return null;
    } catch (error) {
      console.error('Error getting cached metadata:', error.message);
      return null;
    }
  }

  /**
   * Cache connector metadata
   * @private
   */
  async cacheMetadata(connectorId, metadata) {
    try {
      await query(
        `INSERT INTO airbyte_connector_metadata_cache 
         (connector_id, connector_name, metadata, cached_at, expires_at)
         VALUES ($1, $2, $3, NOW(), NOW() + INTERVAL '1 hour')
         ON CONFLICT (connector_id) DO UPDATE SET
         metadata = EXCLUDED.metadata,
         cached_at = NOW(),
         expires_at = NOW() + INTERVAL '1 hour'`,
        [connectorId, metadata.name || connectorId, JSON.stringify(metadata)]
      );
    } catch (error) {
      console.error('Error caching metadata:', error.message);
      // Don't throw - caching failure shouldn't break the request
    }
  }

  /**
   * Clear expired cache entries
   */
  async clearExpiredCache() {
    try {
      const result = await query(
        `DELETE FROM airbyte_connector_metadata_cache WHERE expires_at <= NOW()`
      );
      console.log(`Cleared ${result.rowCount} expired cache entries`);
      return result.rowCount;
    } catch (error) {
      console.error('Error clearing expired cache:', error.message);
      throw new Error(`Failed to clear cache: ${error.message}`);
    }
  }

  /**
   * Clear all cache entries
   */
  async clearAllCache() {
    try {
      const result = await query(
        `DELETE FROM airbyte_connector_metadata_cache`
      );
      console.log(`Cleared all ${result.rowCount} cache entries`);
      return result.rowCount;
    } catch (error) {
      console.error('Error clearing all cache:', error.message);
      throw new Error(`Failed to clear cache: ${error.message}`);
    }
  }

  /**
   * Get cache statistics
   */
  async getCacheStats() {
    try {
      const result = await query(
        `SELECT 
         COUNT(*) as total_entries,
         COUNT(CASE WHEN expires_at > NOW() THEN 1 END) as valid_entries,
         COUNT(CASE WHEN expires_at <= NOW() THEN 1 END) as expired_entries
         FROM airbyte_connector_metadata_cache`
      );

      return result.rows[0];
    } catch (error) {
      console.error('Error getting cache stats:', error.message);
      throw new Error(`Failed to get cache stats: ${error.message}`);
    }
  }

  /**
   * Warm up cache with all connectors
   */
  async warmupCache() {
    try {
      console.log('Warming up connector metadata cache...');
      const connectors = await this.getAllConnectors();

      let cached = 0;
      for (const connector of connectors) {
        try {
          await this.cacheMetadata(connector.sourceDefinitionId, connector);
          cached++;
        } catch (error) {
          console.error(`Failed to cache ${connector.name}:`, error.message);
        }
      }

      console.log(`Cache warmup complete: ${cached}/${connectors.length} connectors cached`);
      return { cached, total: connectors.length };
    } catch (error) {
      console.error('Error warming up cache:', error.message);
      throw new Error(`Failed to warmup cache: ${error.message}`);
    }
  }
}

module.exports = new ConnectorMetadataService();
