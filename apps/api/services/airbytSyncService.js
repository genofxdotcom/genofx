/**
 * Airbyte Sync Service
 * Manages data synchronization operations using Airbyte connectors
 */

const { query } = require('../config/db');
const airbyteBridgeService = require('./airbyteBridgeService');
const airbytCredentialService = require('./airbytCredentialService');
const { v4: uuidv4 } = require('uuid');

class AirbytSyncService {
  /**
   * Start a data sync operation
   */
  async startSync(workspaceId, connectorId, config) {
    try {
      // Get credentials for this connector
      const credentialsData = await airbytCredentialService.getCredentials(workspaceId, connectorId);
      
      if (!credentialsData) {
        throw new Error('No credentials found for this connector');
      }

      // Generate sync ID
      const syncId = uuidv4();

      // Execute connector action via Airbyte
      const syncResult = await airbyteBridgeService.executeConnectorAction(
        connectorId,
        'sync',
        {
          credentials: credentialsData.credentials,
          config: config
        }
      );

      // Store sync history
      const result = await query(
        `INSERT INTO airbyte_sync_history 
         (workspace_id, connector_id, sync_id, status, started_at, sync_config)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id, sync_id, status, started_at`,
        [
          workspaceId,
          connectorId,
          syncId,
          'running',
          new Date(),
          JSON.stringify(config)
        ]
      );

      return {
        syncId,
        status: 'running',
        startedAt: result.rows[0].started_at
      };
    } catch (error) {
      console.error('Error starting sync:', error.message);
      throw new Error(`Failed to start sync: ${error.message}`);
    }
  }

  /**
   * Get current sync status
   */
  async getSyncStatus(syncId) {
    try {
      const result = await query(
        `SELECT id, sync_id, status, started_at, completed_at, records_synced, error_message 
         FROM airbyte_sync_history 
         WHERE sync_id = $1`,
        [syncId]
      );

      if (!result.rows || result.rows.length === 0) {
        throw new Error('Sync not found');
      }

      return result.rows[0];
    } catch (error) {
      console.error('Error getting sync status:', error.message);
      throw new Error(`Failed to get sync status: ${error.message}`);
    }
  }

  /**
   * Update sync status (called by webhook or polling)
   */
  async updateSyncStatus(syncId, status, recordsSynced = null, errorMessage = null) {
    try {
      const completedAt = ['completed', 'failed', 'cancelled'].includes(status) ? new Date() : null;

      const result = await query(
        `UPDATE airbyte_sync_history 
         SET status = $1, 
             completed_at = $2, 
             records_synced = COALESCE($3, records_synced),
             error_message = $4,
             updated_at = CURRENT_TIMESTAMP
         WHERE sync_id = $5
         RETURNING id, sync_id, status, completed_at, records_synced`,
        [status, completedAt, recordsSynced, errorMessage, syncId]
      );

      if (!result.rows || result.rows.length === 0) {
        throw new Error('Sync not found');
      }

      return result.rows[0];
    } catch (error) {
      console.error('Error updating sync status:', error.message);
      throw new Error(`Failed to update sync status: ${error.message}`);
    }
  }

  /**
   * Cancel a running sync
   */
  async cancelSync(syncId) {
    try {
      const result = await query(
        `UPDATE airbyte_sync_history 
         SET status = 'cancelled', 
             completed_at = CURRENT_TIMESTAMP,
             updated_at = CURRENT_TIMESTAMP
         WHERE sync_id = $1 AND status = 'running'
         RETURNING id, sync_id, status`,
        [syncId]
      );

      if (!result.rows || result.rows.length === 0) {
        throw new Error('Sync not found or not running');
      }

      return { success: true, message: 'Sync cancelled' };
    } catch (error) {
      console.error('Error cancelling sync:', error.message);
      throw new Error(`Failed to cancel sync: ${error.message}`);
    }
  }

  /**
   * Get sync history for a connector
   */
  async getSyncHistory(workspaceId, connectorId, limit = 50) {
    try {
      const result = await query(
        `SELECT id, sync_id, status, started_at, completed_at, records_synced, error_message, created_at
         FROM airbyte_sync_history 
         WHERE workspace_id = $1 AND connector_id = $2
         ORDER BY created_at DESC
         LIMIT $3`,
        [workspaceId, connectorId, limit]
      );

      return result.rows || [];
    } catch (error) {
      console.error('Error getting sync history:', error.message);
      throw new Error(`Failed to get sync history: ${error.message}`);
    }
  }

  /**
   * Get all syncs for a workspace
   */
  async getWorkspaceSyncs(workspaceId, limit = 100) {
    try {
      const result = await query(
        `SELECT id, sync_id, connector_id, status, started_at, completed_at, records_synced, created_at
         FROM airbyte_sync_history 
         WHERE workspace_id = $1
         ORDER BY created_at DESC
         LIMIT $2`,
        [workspaceId, limit]
      );

      return result.rows || [];
    } catch (error) {
      console.error('Error getting workspace syncs:', error.message);
      throw new Error(`Failed to get workspace syncs: ${error.message}`);
    }
  }

  /**
   * Retry a failed sync
   */
  async retrySync(syncId) {
    try {
      // Get the original sync
      const syncResult = await query(
        `SELECT workspace_id, connector_id, sync_config, status 
         FROM airbyte_sync_history 
         WHERE sync_id = $1`,
        [syncId]
      );

      if (!syncResult.rows || syncResult.rows.length === 0) {
        throw new Error('Sync not found');
      }

      const originalSync = syncResult.rows[0];

      // Only allow retry for failed syncs
      if (originalSync.status !== 'failed') {
        throw new Error('Only failed syncs can be retried');
      }

      // Start a new sync with the same configuration
      const newSync = await this.startSync(
        originalSync.workspace_id,
        originalSync.connector_id,
        JSON.parse(originalSync.sync_config)
      );

      return newSync;
    } catch (error) {
      console.error('Error retrying sync:', error.message);
      throw new Error(`Failed to retry sync: ${error.message}`);
    }
  }

  /**
   * Get sync statistics for a connector
   */
  async getSyncStats(workspaceId, connectorId) {
    try {
      const result = await query(
        `SELECT 
           COUNT(*) as total_syncs,
           SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) as successful_syncs,
           SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) as failed_syncs,
           SUM(CASE WHEN status = 'running' THEN 1 ELSE 0 END) as running_syncs,
           SUM(records_synced) as total_records_synced,
           AVG(EXTRACT(EPOCH FROM (completed_at - started_at))) as avg_sync_duration
         FROM airbyte_sync_history 
         WHERE workspace_id = $1 AND connector_id = $2`,
        [workspaceId, connectorId]
      );

      return result.rows[0] || {
        total_syncs: 0,
        successful_syncs: 0,
        failed_syncs: 0,
        running_syncs: 0,
        total_records_synced: 0,
        avg_sync_duration: 0
      };
    } catch (error) {
      console.error('Error getting sync stats:', error.message);
      throw new Error(`Failed to get sync stats: ${error.message}`);
    }
  }

  /**
   * Clean up old sync history (older than 90 days)
   */
  async cleanupOldSyncs(daysOld = 90) {
    try {
      const result = await query(
        `DELETE FROM airbyte_sync_history 
         WHERE created_at < NOW() - INTERVAL '${daysOld} days'
         RETURNING id`,
      );

      return {
        deletedCount: result.rowCount,
        message: `Deleted ${result.rowCount} old sync records`
      };
    } catch (error) {
      console.error('Error cleaning up old syncs:', error.message);
      throw new Error(`Failed to cleanup old syncs: ${error.message}`);
    }
  }
}

module.exports = new AirbytSyncService();

