const { v4: uuidv4 } = require('uuid');
const db = require('../config/database');
const AuditLogger = require('./auditLogger');

/**
 * Permission Manager Service
 * Handles granular connector access control and permission management
 * 
 * Validates Requirements:
 * - 5.1: Default permissions for all apps when connector configured
 * - 5.2: Update connector permissions
 * - 5.3: Verify app has permission before access
 * - 5.4: Return 403 Forbidden if no permission
 * - 5.5: Remove permissions when app deleted
 * - 5.6: Remove permissions when connector deleted
 * - 5.7: Display permissions and allow bulk updates
 */
class PermissionManager {
  constructor(auditLogger = null) {
    this.auditLogger = auditLogger || new AuditLogger(db);
  }

  /**
   * Grant permission for an app to access a connector
   * 
   * @param {string} workspaceId - Workspace ID
   * @param {string} connectorId - Connector ID
   * @param {string} appId - App ID
   * @param {string} permissionLevel - Permission level ('read', 'write', 'admin')
   * @param {string} grantedBy - User ID who granted permission
   * @param {Date} expiresAt - Optional expiration date
   * @returns {Promise<Object>} Permission object
   */
  async grantPermission(workspaceId, connectorId, appId, permissionLevel = 'read', grantedBy, expiresAt = null) {
    try {
      // Validate inputs
      if (!workspaceId || !connectorId || !appId || !grantedBy) {
        throw new Error('Missing required parameters: workspaceId, connectorId, appId, grantedBy');
      }

      if (!['read', 'write', 'admin'].includes(permissionLevel)) {
        throw new Error('Invalid permission level. Must be one of: read, write, admin');
      }

      const permissionId = uuidv4();
      const grantedAt = new Date();

      // Insert or update permission
      const result = await db.query(
        `INSERT INTO connector_permissions 
         (id, workspace_id, connector_id, app_id, permission_level, granted_at, granted_by, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (workspace_id, connector_id, app_id) DO UPDATE SET
         permission_level = $5, granted_at = $6, granted_by = $7, expires_at = $8
         RETURNING *`,
        [permissionId, workspaceId, connectorId, appId, permissionLevel, grantedAt, grantedBy, expiresAt]
      );

      const permission = result.rows[0];

      // Audit log
      await this.auditLogger.log({
        type: 'permission_granted',
        severity: 'info',
        userId: grantedBy,
        workspaceId,
        appId,
        details: {
          connectorId,
          permissionLevel,
          expiresAt: expiresAt?.toISOString() || null,
          action: 'grant_permission'
        }
      });

      return permission;
    } catch (error) {
      console.error('[PermissionManager] Error granting permission:', error);
      throw error;
    }
  }

  /**
   * Revoke permission for an app to access a connector
   * 
   * @param {string} workspaceId - Workspace ID
   * @param {string} connectorId - Connector ID
   * @param {string} appId - App ID
   * @param {string} revokedBy - User ID who revoked permission
   * @returns {Promise<boolean>} Success status
   */
  async revokePermission(workspaceId, connectorId, appId, revokedBy) {
    try {
      // Validate inputs
      if (!workspaceId || !connectorId || !appId || !revokedBy) {
        throw new Error('Missing required parameters: workspaceId, connectorId, appId, revokedBy');
      }

      // Delete permission
      const result = await db.query(
        `DELETE FROM connector_permissions 
         WHERE workspace_id = $1 AND connector_id = $2 AND app_id = $3
         RETURNING id`,
        [workspaceId, connectorId, appId]
      );

      const deleted = result.rows.length > 0;

      if (deleted) {
        // Audit log
        await this.auditLogger.log({
          type: 'permission_revoked',
          severity: 'info',
          userId: revokedBy,
          workspaceId,
          appId,
          details: {
            connectorId,
            action: 'revoke_permission'
          }
        });
      }

      return deleted;
    } catch (error) {
      console.error('[PermissionManager] Error revoking permission:', error);
      throw error;
    }
  }

  /**
   * Check if an app has permission to access a connector
   * 
   * @param {string} workspaceId - Workspace ID
   * @param {string} connectorId - Connector ID
   * @param {string} appId - App ID
   * @param {string} requiredLevel - Required permission level ('read', 'write', 'admin')
   * @returns {Promise<boolean>} True if app has permission
   */
  async checkPermission(workspaceId, connectorId, appId, requiredLevel = 'read') {
    try {
      // Validate inputs
      if (!workspaceId || !connectorId || !appId) {
        throw new Error('Missing required parameters: workspaceId, connectorId, appId');
      }

      if (!['read', 'write', 'admin'].includes(requiredLevel)) {
        throw new Error('Invalid required level. Must be one of: read, write, admin');
      }

      // Query permission
      const result = await db.query(
        `SELECT permission_level, expires_at FROM connector_permissions 
         WHERE workspace_id = $1 AND connector_id = $2 AND app_id = $3`,
        [workspaceId, connectorId, appId]
      );

      if (result.rows.length === 0) {
        return false;
      }

      const permission = result.rows[0];

      // Check expiration
      if (permission.expires_at && new Date(permission.expires_at) < new Date()) {
        return false;
      }

      // Check permission level hierarchy: admin > write > read
      const levelHierarchy = { read: 1, write: 2, admin: 3 };
      const hasLevel = levelHierarchy[permission.permission_level] >= levelHierarchy[requiredLevel];

      return hasLevel;
    } catch (error) {
      console.error('[PermissionManager] Error checking permission:', error);
      throw error;
    }
  }

  /**
   * List all permissions for a connector
   * 
   * @param {string} workspaceId - Workspace ID
   * @param {string} connectorId - Connector ID
   * @param {Object} options - Query options
   * @param {number} options.limit - Result limit (default: 100)
   * @param {number} options.offset - Result offset (default: 0)
   * @returns {Promise<Object>} Permissions list with total count
   */
  async listPermissions(workspaceId, connectorId, options = {}) {
    try {
      // Validate inputs
      if (!workspaceId || !connectorId) {
        throw new Error('Missing required parameters: workspaceId, connectorId');
      }

      const limit = Math.min(options.limit || 100, 1000);
      const offset = options.offset || 0;

      // Get total count
      const countResult = await db.query(
        `SELECT COUNT(*) as total FROM connector_permissions 
         WHERE workspace_id = $1 AND connector_id = $2`,
        [workspaceId, connectorId]
      );

      const total = parseInt(countResult.rows[0].total, 10);

      // Get permissions
      const result = await db.query(
        `SELECT id, workspace_id, connector_id, app_id, permission_level, granted_at, granted_by, expires_at
         FROM connector_permissions 
         WHERE workspace_id = $1 AND connector_id = $2
         ORDER BY granted_at DESC
         LIMIT $3 OFFSET $4`,
        [workspaceId, connectorId, limit, offset]
      );

      return {
        permissions: result.rows,
        total,
        limit,
        offset
      };
    } catch (error) {
      console.error('[PermissionManager] Error listing permissions:', error);
      throw error;
    }
  }

  /**
   * Bulk update permissions for a connector
   * 
   * @param {string} workspaceId - Workspace ID
   * @param {string} connectorId - Connector ID
   * @param {Array<Object>} updates - Array of permission updates
   * @param {string} updates[].appId - App ID
   * @param {string} updates[].permissionLevel - New permission level
   * @param {Date} updates[].expiresAt - Optional expiration date
   * @param {string} updatedBy - User ID who made updates
   * @returns {Promise<Object>} Update results
   */
  async bulkUpdatePermissions(workspaceId, connectorId, updates, updatedBy) {
    try {
      // Validate inputs
      if (!workspaceId || !connectorId || !Array.isArray(updates) || !updatedBy) {
        throw new Error('Missing required parameters: workspaceId, connectorId, updates (array), updatedBy');
      }

      if (updates.length === 0) {
        return { updated: 0, failed: 0, results: [] };
      }

      const client = await db.getClient();
      const results = [];
      let updated = 0;
      let failed = 0;

      try {
        await client.query('BEGIN');

        for (const update of updates) {
          try {
            const { appId, permissionLevel, expiresAt } = update;

            if (!appId || !permissionLevel) {
              failed++;
              results.push({
                appId,
                success: false,
                error: 'Missing appId or permissionLevel'
              });
              continue;
            }

            if (!['read', 'write', 'admin'].includes(permissionLevel)) {
              failed++;
              results.push({
                appId,
                success: false,
                error: 'Invalid permission level'
              });
              continue;
            }

            const permissionId = uuidv4();
            const grantedAt = new Date();

            await client.query(
              `INSERT INTO connector_permissions 
               (id, workspace_id, connector_id, app_id, permission_level, granted_at, granted_by, expires_at)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
               ON CONFLICT (workspace_id, connector_id, app_id) DO UPDATE SET
               permission_level = $5, granted_at = $6, granted_by = $7, expires_at = $8`,
              [permissionId, workspaceId, connectorId, appId, permissionLevel, grantedAt, updatedBy, expiresAt || null]
            );

            updated++;
            results.push({
              appId,
              success: true,
              permissionLevel
            });
          } catch (itemError) {
            failed++;
            results.push({
              appId: update.appId,
              success: false,
              error: itemError.message
            });
          }
        }

        await client.query('COMMIT');

        // Audit log
        await this.auditLogger.log({
          type: 'permissions_bulk_updated',
          severity: 'info',
          userId: updatedBy,
          workspaceId,
          details: {
            connectorId,
            totalUpdates: updates.length,
            successful: updated,
            failed,
            action: 'bulk_update_permissions'
          }
        });

        return { updated, failed, results };
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
    } catch (error) {
      console.error('[PermissionManager] Error bulk updating permissions:', error);
      throw error;
    }
  }

  /**
   * Create default permissions for all apps when connector is configured
   * 
   * @param {string} workspaceId - Workspace ID
   * @param {string} connectorId - Connector ID
   * @param {string} createdBy - User ID who created the connector
   * @returns {Promise<number>} Number of permissions created
   */
  async createDefaultPermissions(workspaceId, connectorId, createdBy) {
    try {
      // Validate inputs
      if (!workspaceId || !connectorId || !createdBy) {
        throw new Error('Missing required parameters: workspaceId, connectorId, createdBy');
      }

      // Get all apps in workspace
      const appsResult = await db.query(
        `SELECT id FROM apps WHERE workspace_id = $1`,
        [workspaceId]
      );

      const apps = appsResult.rows;
      let permissionsCreated = 0;

      if (apps.length === 0) {
        return 0;
      }

      const client = await db.getClient();

      try {
        await client.query('BEGIN');

        for (const app of apps) {
          const permissionId = uuidv4();
          const grantedAt = new Date();

          await client.query(
            `INSERT INTO connector_permissions 
             (id, workspace_id, connector_id, app_id, permission_level, granted_at, granted_by, expires_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, NULL)
             ON CONFLICT (workspace_id, connector_id, app_id) DO NOTHING`,
            [permissionId, workspaceId, connectorId, app.id, 'read', grantedAt, createdBy]
          );

          permissionsCreated++;
        }

        await client.query('COMMIT');

        // Audit log
        await this.auditLogger.log({
          type: 'default_permissions_created',
          severity: 'info',
          userId: createdBy,
          workspaceId,
          details: {
            connectorId,
            appsCount: apps.length,
            action: 'create_default_permissions'
          }
        });

        return permissionsCreated;
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
    } catch (error) {
      console.error('[PermissionManager] Error creating default permissions:', error);
      throw error;
    }
  }

  /**
   * Remove all permissions for an app
   * 
   * @param {string} workspaceId - Workspace ID
   * @param {string} appId - App ID
   * @param {string} removedBy - User ID who removed permissions
   * @returns {Promise<number>} Number of permissions removed
   */
  async removeAppPermissions(workspaceId, appId, removedBy) {
    try {
      // Validate inputs
      if (!workspaceId || !appId || !removedBy) {
        throw new Error('Missing required parameters: workspaceId, appId, removedBy');
      }

      const result = await db.query(
        `DELETE FROM connector_permissions 
         WHERE workspace_id = $1 AND app_id = $2
         RETURNING id`,
        [workspaceId, appId]
      );

      const removed = result.rows.length;

      if (removed > 0) {
        // Audit log
        await this.auditLogger.log({
          type: 'app_permissions_removed',
          severity: 'info',
          userId: removedBy,
          workspaceId,
          appId,
          details: {
            permissionsRemoved: removed,
            action: 'remove_app_permissions'
          }
        });
      }

      return removed;
    } catch (error) {
      console.error('[PermissionManager] Error removing app permissions:', error);
      throw error;
    }
  }

  /**
   * Remove all permissions for a connector
   * 
   * @param {string} workspaceId - Workspace ID
   * @param {string} connectorId - Connector ID
   * @param {string} removedBy - User ID who removed permissions
   * @returns {Promise<number>} Number of permissions removed
   */
  async removeConnectorPermissions(workspaceId, connectorId, removedBy) {
    try {
      // Validate inputs
      if (!workspaceId || !connectorId || !removedBy) {
        throw new Error('Missing required parameters: workspaceId, connectorId, removedBy');
      }

      const result = await db.query(
        `DELETE FROM connector_permissions 
         WHERE workspace_id = $1 AND connector_id = $2
         RETURNING id`,
        [workspaceId, connectorId]
      );

      const removed = result.rows.length;

      if (removed > 0) {
        // Audit log
        await this.auditLogger.log({
          type: 'connector_permissions_removed',
          severity: 'info',
          userId: removedBy,
          workspaceId,
          details: {
            connectorId,
            permissionsRemoved: removed,
            action: 'remove_connector_permissions'
          }
        });
      }

      return removed;
    } catch (error) {
      console.error('[PermissionManager] Error removing connector permissions:', error);
      throw error;
    }
  }

  /**
   * Get permission summary for a connector
   * 
   * @param {string} workspaceId - Workspace ID
   * @param {string} connectorId - Connector ID
   * @returns {Promise<Object>} Permission summary
   */
  async getPermissionSummary(workspaceId, connectorId) {
    try {
      // Validate inputs
      if (!workspaceId || !connectorId) {
        throw new Error('Missing required parameters: workspaceId, connectorId');
      }

      const result = await db.query(
        `SELECT permission_level, COUNT(*) as count
         FROM connector_permissions 
         WHERE workspace_id = $1 AND connector_id = $2
         GROUP BY permission_level`,
        [workspaceId, connectorId]
      );

      const summary = {
        read: 0,
        write: 0,
        admin: 0,
        total: 0
      };

      result.rows.forEach(row => {
        summary[row.permission_level] = parseInt(row.count, 10);
        summary.total += parseInt(row.count, 10);
      });

      return summary;
    } catch (error) {
      console.error('[PermissionManager] Error getting permission summary:', error);
      throw error;
    }
  }
}

module.exports = PermissionManager;
