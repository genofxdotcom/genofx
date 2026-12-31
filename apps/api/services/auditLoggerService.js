/**
 * Audit Logger Service
 * Comprehensive audit trail for all workspace actions
 */

const { Pool } = require('pg');
const crypto = require('crypto');

class AuditLoggerService {
    constructor(pool) {
        this.pool = pool;
    }

    /**
     * Log an action to audit trail
     */
    async log({
        workspace_id,
        user_id,
        action,
        resource_type,
        resource_id,
        status = 'success',
        changes = {},
        metadata = {},
        ip_address,
        user_agent,
        duration_ms,
        retention_days = 90
    }) {
        const logId = `log_${crypto.randomBytes(16).toString('hex')}`;
        const retained_until = retention_days ? new Date(Date.now() + retention_days * 24 * 60 * 60 * 1000) : null;

        await this.pool.query(
            `INSERT INTO audit_logs_v2 
             (id, workspace_id, user_id, action, resource_type, resource_id, status, changes, metadata, ip_address, user_agent, duration_ms, retained_until)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
            [logId, workspace_id, user_id, action, resource_type, resource_id, status, JSON.stringify(changes), JSON.stringify(metadata), ip_address, user_agent, duration_ms, retained_until]
        );

        return logId;
    }

    /**
     * Get audit logs for workspace
     */
    async getLogs(workspace_id, {
        limit = 100,
        offset = 0,
        user_id,
        action,
        resource_type,
        resource_id,
        start_date,
        end_date,
        status
    } = {}) {
        let query = `SELECT * FROM audit_logs_v2 WHERE workspace_id = $1`;
        const params = [workspace_id];
        let paramIndex = 2;

        if (user_id) {
            query += ` AND user_id = $${paramIndex++}`;
            params.push(user_id);
        }

        if (action) {
            query += ` AND action = $${paramIndex++}`;
            params.push(action);
        }

        if (resource_type) {
            query += ` AND resource_type = $${paramIndex++}`;
            params.push(resource_type);
        }

        if (resource_id) {
            query += ` AND resource_id = $${paramIndex++}`;
            params.push(resource_id);
        }

        if (start_date) {
            query += ` AND timestamp >= $${paramIndex++}`;
            params.push(start_date);
        }

        if (end_date) {
            query += ` AND timestamp <= $${paramIndex++}`;
            params.push(end_date);
        }

        if (status) {
            query += ` AND status = $${paramIndex++}`;
            params.push(status);
        }

        query += ` ORDER BY timestamp DESC LIMIT $${paramIndex++} OFFSET $${paramIndex}`;
        params.push(limit, offset);

        const result = await this.pool.query(query, params);
        return result.rows;
    }

    /**
     * Get audit log statistics
     */
    async getStats(workspace_id, { start_date, end_date } = {}) {
        let query = `
            SELECT 
                COUNT(*) as total_events,
                COUNT(DISTINCT user_id) as unique_users,
                COUNT(DISTINCT resource_type) as resource_types,
                COUNT(CASE WHEN status = 'failure' THEN 1 END) as failed_events,
                json_object_agg(action, action_count) as actions_breakdown
            FROM (
                SELECT action, COUNT(*) as action_count
                FROM audit_logs_v2
                WHERE workspace_id = $1
        `;
        
        const params = [workspace_id];
        let paramIndex = 2;

        if (start_date) {
            query += ` AND timestamp >= $${paramIndex++}`;
            params.push(start_date);
        }

        if (end_date) {
            query += ` AND timestamp <= $${paramIndex++}`;
            params.push(end_date);
        }

        query += ` GROUP BY action) subq, audit_logs_v2 WHERE workspace_id = $1`;
        
        if (start_date) {
            query += ` AND timestamp >= $2`;
        }

        if (end_date) {
            query += ` AND timestamp <= $${start_date ? 3 : 2}`;
        }

        const result = await this.pool.query(query, params);
        return result.rows[0] || {};
    }

    /**
     * Export audit logs to JSON
     */
    async exportLogs(workspace_id, filters = {}) {
        const logs = await this.getLogs(workspace_id, { ...filters, limit: 10000 });
        return logs;
    }

    /**
     * Cleanup expired logs
     */
    async cleanupExpiredLogs() {
        const result = await this.pool.query(
            `DELETE FROM audit_logs_v2 WHERE retained_until < NOW()`
        );
        return result.rowCount;
    }
}

module.exports = AuditLoggerService;
