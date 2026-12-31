/**
 * Audit Log Service
 * Tracks all actions performed in the workspace for compliance and debugging
 */

const { query } = require('../config/db');
const { log } = require('../utils/logger');

class AuditLogService {
  /**
   * Log an action
   */
  async logAction(workspaceId, data) {
    try {
      const {
        userId,
        userName,
        action,
        resource,
        resourceId,
        resourceName,
        details,
        ipAddress,
        status,
        errorMessage,
        cuConsumed,
      } = data;

      const result = await query(
        `INSERT INTO audit_logs 
         (workspace_id, user_id, user_name, action, resource, resource_id, resource_name, details, ip_address, status, error_message, cu_consumed, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, NOW())
         RETURNING id, created_at`,
        [
          workspaceId,
          userId,
          userName,
          action,
          resource,
          resourceId,
          resourceName,
          JSON.stringify(details || {}),
          ipAddress,
          status || 'success',
          errorMessage || null,
          cuConsumed || 0,
        ]
      );

      const logEntry = result.rows[0];
      log.info('[AuditLog] Action logged', {
        workspaceId,
        action,
        resource,
        resourceId,
        status,
      });

      return {
        id: logEntry.id,
        timestamp: logEntry.created_at.toISOString(),
        userId,
        userName,
        action,
        resource,
        resourceId,
        resourceName,
        details: details || {},
        ipAddress,
        status: status || 'success',
        errorMessage: errorMessage || null,
        cuConsumed: cuConsumed || 0,
      };
    } catch (error) {
      log.error('[AuditLog] Failed to log action', {
        workspaceId,
        action: data.action,
        error: error.message,
      });
      throw error;
    }
  }

  /**
   * Get audit logs for a workspace
   */
  async getLogs(workspaceId, filters = {}) {
    try {
      const {
        action,
        resource,
        startDate,
        endDate,
        limit = 50,
        offset = 0,
      } = filters;

      let whereClause = 'WHERE workspace_id = $1';
      const params = [workspaceId];
      let paramIndex = 2;

      if (action) {
        whereClause += ` AND action = $${paramIndex}`;
        params.push(action);
        paramIndex++;
      }

      if (resource) {
        whereClause += ` AND resource = $${paramIndex}`;
        params.push(resource);
        paramIndex++;
      }

      if (startDate) {
        whereClause += ` AND created_at >= $${paramIndex}`;
        params.push(startDate);
        paramIndex++;
      }

      if (endDate) {
        whereClause += ` AND created_at <= $${paramIndex}`;
        params.push(endDate);
        paramIndex++;
      }

      // Get total count
      const countResult = await query(
        `SELECT COUNT(*) as total FROM audit_logs ${whereClause}`,
        params
      );
      const total = parseInt(countResult.rows[0].total, 10);

      // Get paginated results
      const logsResult = await query(
        `SELECT id, created_at, user_id, user_name, action, resource, resource_id, resource_name, details, ip_address, status, error_message, cu_consumed
         FROM audit_logs
         ${whereClause}
         ORDER BY created_at DESC
         LIMIT $${paramIndex} OFFSET $${paramIndex + 1}`,
        [...params, limit, offset]
      );

      const logs = logsResult.rows.map((row) => ({
        id: row.id,
        timestamp: row.created_at.toISOString(),
        userId: row.user_id,
        userName: row.user_name,
        action: row.action,
        resource: row.resource,
        resourceId: row.resource_id,
        resourceName: row.resource_name,
        details: JSON.parse(row.details || '{}'),
        ipAddress: row.ip_address,
        status: row.status,
        errorMessage: row.error_message,
        cuConsumed: row.cu_consumed,
      }));

      return {
        logs,
        total,
        limit,
        offset,
      };
    } catch (error) {
      log.error('[AuditLog] Failed to get logs', {
        workspaceId,
        error: error.message,
      });
      throw error;
    }
  }

  /**
   * Export audit logs (Enterprise only)
   */
  async exportLogs(workspaceId, format = 'csv') {
    try {
      const result = await query(
        `SELECT id, created_at, user_id, user_name, action, resource, resource_id, resource_name, details, ip_address, status, error_message, cu_consumed
         FROM audit_logs
         WHERE workspace_id = $1
         ORDER BY created_at DESC`,
        [workspaceId]
      );

      const logs = result.rows.map((row) => ({
        id: row.id,
        timestamp: row.created_at.toISOString(),
        userId: row.user_id,
        userName: row.user_name,
        action: row.action,
        resource: row.resource,
        resourceId: row.resource_id,
        resourceName: row.resource_name,
        details: JSON.parse(row.details || '{}'),
        ipAddress: row.ip_address,
        status: row.status,
        errorMessage: row.error_message,
        cuConsumed: row.cu_consumed,
      }));

      if (format === 'csv') {
        return this.convertToCSV(logs);
      } else if (format === 'json') {
        return JSON.stringify(logs, null, 2);
      }

      return logs;
    } catch (error) {
      log.error('[AuditLog] Failed to export logs', {
        workspaceId,
        error: error.message,
      });
      throw error;
    }
  }

  /**
   * Convert logs to CSV format
   */
  convertToCSV(logs) {
    const headers = [
      'ID',
      'Timestamp',
      'User ID',
      'User Name',
      'Action',
      'Resource',
      'Resource ID',
      'Resource Name',
      'IP Address',
      'Status',
      'Error Message',
      'CU Consumed',
    ];

    const rows = logs.map((log) => [
      log.id,
      log.timestamp,
      log.userId,
      log.userName,
      log.action,
      log.resource,
      log.resourceId,
      log.resourceName,
      log.ipAddress,
      log.status,
      log.errorMessage || '',
      log.cuConsumed,
    ]);

    const csv = [
      headers.join(','),
      ...rows.map((row) =>
        row
          .map((cell) => {
            if (typeof cell === 'string' && (cell.includes(',') || cell.includes('"'))) {
              return `"${cell.replace(/"/g, '""')}"`;
            }
            return cell;
          })
          .join(',')
      ),
    ].join('\n');

    return csv;
  }
}

module.exports = new AuditLogService();
