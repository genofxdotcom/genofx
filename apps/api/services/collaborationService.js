/**
 * Workspace Collaboration Service
 * Handles workspace members, invitations, and access control
 */

const { Pool } = require('pg');
const crypto = require('crypto');

class CollaborationService {
    constructor(pool) {
        this.pool = pool;
    }

    /**
     * Add member to workspace
     */
    async addMember({ workspace_id, user_id, role = 'member', invited_by, permissions = {} }) {
        const result = await this.pool.query(
            `INSERT INTO workspace_members 
             (workspace_id, user_id, role, permissions, invited_by)
             VALUES ($1, $2, $3, $4, $5)
             ON CONFLICT (workspace_id, user_id) DO UPDATE SET
                role = EXCLUDED.role,
                permissions = EXCLUDED.permissions,
                status = 'active',
                updated_at = NOW()
             RETURNING *`,
            [workspace_id, user_id, role, JSON.stringify(permissions), invited_by]
        );

        return result.rows[0];
    }

    /**
     * Create workspace invitation
     */
    async createInvitation({ workspace_id, email, role = 'member', invited_by, message, expiresInHours = 168 }) {
        const invitationId = `inv_${crypto.randomBytes(16).toString('hex')}`;
        const token = crypto.randomBytes(32).toString('hex');
        const expiresAt = new Date(Date.now() + expiresInHours * 60 * 60 * 1000);

        const result = await this.pool.query(
            `INSERT INTO workspace_invitations 
             (id, workspace_id, email, role, invited_by, token, expires_at, message)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
             RETURNING *`,
            [invitationId, workspace_id, email.toLowerCase(), role, invited_by, token, expiresAt, message]
        );

        return result.rows[0];
    }

    /**
     * Get invitation by token
     */
    async getInvitationByToken(token) {
        const result = await this.pool.query(
            `SELECT * FROM workspace_invitations 
             WHERE token = $1 AND status = 'pending' AND expires_at > NOW()`,
            [token]
        );

        return result.rows.length > 0 ? result.rows[0] : null;
    }

    /**
     * Accept invitation
     */
    async acceptInvitation(token, user_id) {
        const client = await this.pool.connect();

        try {
            await client.query('BEGIN');

            // Get invitation
            const invResult = await client.query(
                `SELECT * FROM workspace_invitations 
                 WHERE token = $1 AND status = 'pending' AND expires_at > NOW()`,
                [token]
            );

            if (invResult.rows.length === 0) {
                await client.query('ROLLBACK');
                return { success: false, error: 'Invalid or expired invitation' };
            }

            const invitation = invResult.rows[0];

            // Add member
            await client.query(
                `INSERT INTO workspace_members 
                 (workspace_id, user_id, role, invited_by, status)
                 VALUES ($1, $2, $3, $4, 'active')
                 ON CONFLICT (workspace_id, user_id) DO UPDATE SET
                    role = EXCLUDED.role,
                    status = 'active',
                    updated_at = NOW()`,
                [invitation.workspace_id, user_id, invitation.role, invitation.invited_by]
            );

            // Mark invitation as accepted
            await client.query(
                `UPDATE workspace_invitations 
                 SET status = 'accepted', accepted_by = $1, accepted_at = NOW(), updated_at = NOW()
                 WHERE id = $2`,
                [user_id, invitation.id]
            );

            // Log access
            await this.logAccess(client, {
                workspace_id: invitation.workspace_id,
                user_id,
                action: 'workspace.invitation_accepted',
                resource_type: 'workspace',
                resource_id: invitation.workspace_id,
                status: 'allowed'
            });

            await client.query('COMMIT');

            return { success: true, workspace_id: invitation.workspace_id, role: invitation.role };

        } catch (error) {
            await client.query('ROLLBACK');
            throw error;
        } finally {
            client.release();
        }
    }

    /**
     * Decline invitation
     */
    async declineInvitation(token) {
        await this.pool.query(
            `UPDATE workspace_invitations 
             SET status = 'cancelled', updated_at = NOW()
             WHERE token = $1 AND status = 'pending'`,
            [token]
        );
    }

    /**
     * Get workspace members
     */
    async getWorkspaceMembers(workspace_id) {
        try {
            const result = await this.pool.query(
                `SELECT * FROM workspace_members 
                 WHERE workspace_id = $1 AND status = 'active'
                 ORDER BY joined_at ASC`,
                [workspace_id]
            );
            return result.rows;
        } catch (err) {
            if (err.code === '42P01' || err.code === '22P02') return []; // table missing or column type mismatch
            throw err;
        }
    }

    /**
     * Remove member from workspace
     */
    async removeMember(workspace_id, user_id, removed_by) {
        const client = await this.pool.connect();

        try {
            await client.query('BEGIN');

            // Update status to suspended
            await client.query(
                `UPDATE workspace_members 
                 SET status = 'suspended', updated_at = NOW()
                 WHERE workspace_id = $1 AND user_id = $2`,
                [workspace_id, user_id]
            );

            // Log access
            await this.logAccess(client, {
                workspace_id,
                user_id: removed_by,
                action: 'workspace.member_removed',
                resource_type: 'member',
                resource_id: user_id,
                status: 'allowed',
                metadata: { removed_user_id: user_id }
            });

            await client.query('COMMIT');

        } catch (error) {
            await client.query('ROLLBACK');
            throw error;
        } finally {
            client.release();
        }
    }

    /**
     * Update member role
     */
    async updateMemberRole(workspace_id, user_id, role, updated_by) {
        const client = await this.pool.connect();

        try {
            await client.query('BEGIN');

            await client.query(
                `UPDATE workspace_members 
                 SET role = $1, updated_at = NOW()
                 WHERE workspace_id = $2 AND user_id = $3`,
                [role, workspace_id, user_id]
            );

            await this.logAccess(client, {
                workspace_id,
                user_id: updated_by,
                action: 'workspace.member_role_updated',
                resource_type: 'member',
                resource_id: user_id,
                status: 'allowed',
                metadata: { new_role: role, target_user_id: user_id }
            });

            await client.query('COMMIT');

        } catch (error) {
            await client.query('ROLLBACK');
            throw error;
        } finally {
            client.release();
        }
    }

    /**
     * Check if user has access to workspace
     */
    async hasWorkspaceAccess(workspace_id, user_id) {
        const result = await this.pool.query(
            `SELECT role, permissions FROM workspace_members 
             WHERE workspace_id = $1 AND user_id = $2 AND status = 'active'`,
            [workspace_id, user_id]
        );

        return result.rows.length > 0 ? result.rows[0] : null;
    }

    /**
     * Check if user has specific permission
     */
    async hasPermission(workspace_id, user_id, permissionKey) {
        const member = await this.hasWorkspaceAccess(workspace_id, user_id);
        if (!member) return false;

        // Owner and admin have all permissions
        if (member.role === 'owner' || member.role === 'admin') return true;

        // Check custom permissions
        const permissions = member.permissions || {};
        return permissions[permissionKey] === true;
    }

    /**
     * Log access action
     */
    async logAccess(clientOrPool, { workspace_id, user_id, action, resource_type, resource_id, status = 'allowed', ip_address, user_agent, metadata = {} }) {
        const logId = `log_${crypto.randomBytes(16).toString('hex')}`;

        await clientOrPool.query(
            `INSERT INTO access_logs 
             (id, workspace_id, user_id, action, resource_type, resource_id, status, ip_address, user_agent, metadata)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
            [logId, workspace_id, user_id, action, resource_type, resource_id, status, ip_address, user_agent, JSON.stringify(metadata)]
        );
    }

    /**
     * Get access logs for workspace
     */
    async getAccessLogs(workspace_id, { limit = 100, offset = 0, action, user_id } = {}) {
        let query = `SELECT * FROM access_logs WHERE workspace_id = $1`;
        const params = [workspace_id];
        let paramIndex = 2;

        if (action) {
            query += ` AND action = $${paramIndex++}`;
            params.push(action);
        }

        if (user_id) {
            query += ` AND user_id = $${paramIndex++}`;
            params.push(user_id);
        }

        query += ` ORDER BY created_at DESC LIMIT $${paramIndex++} OFFSET $${paramIndex}`;
        params.push(limit, offset);

        const result = await this.pool.query(query, params);
        return result.rows;
    }

    /**
     * Get pending invitations for workspace
     */
async getPendingInvitations(workspace_id) {
        const result = await this.pool.query(
            `SELECT * FROM workspace_invitations 
             WHERE workspace_id = $1 AND status = 'pending' AND expires_at > NOW()
             ORDER BY created_at DESC`,
            [workspace_id]
        );

        return result.rows;
    }

    /**
     * Cancel invitation
     */
    async cancelInvitation(invitation_id, cancelled_by) {
        await this.pool.query(
            `UPDATE workspace_invitations 
             SET status = 'cancelled', updated_at = NOW()
             WHERE id = $1`,
            [invitation_id]
        );
    }
}

module.exports = CollaborationService;
