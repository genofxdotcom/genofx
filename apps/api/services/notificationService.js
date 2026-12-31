// Migrated from DynamoDB → RDS (PostgreSQL)
const { query } = require('../config/db');
const { v4: uuidv4 } = require('uuid');

// Ensure the notifications table exists in RDS
const initTable = async () => {
    await query(`
        CREATE TABLE IF NOT EXISTS notifications (
            id VARCHAR(64) PRIMARY KEY,
            user_id VARCHAR(255) NOT NULL,
            type VARCHAR(64) NOT NULL,
            status VARCHAR(16) NOT NULL DEFAULT 'unread',
            data JSONB DEFAULT '{}',
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
    `);
    await query(`CREATE INDEX IF NOT EXISTS idx_notifications_user_id ON notifications(user_id)`);
    await query(`CREATE INDEX IF NOT EXISTS idx_notifications_user_status ON notifications(user_id, status)`);
};

// Run init once on first use
let _initialized = false;
const ensureInit = async () => {
    if (_initialized) return;
    try { await initTable(); _initialized = true; } catch (e) { /* already exists */ _initialized = true; }
};

/**
 * Create a workspace invitation notification
 */
exports.createWorkspaceInvitationNotification = async (userId, invitation) => {
    await ensureInit();
    const notificationId = uuidv4();
    const timestamp = new Date().toISOString();

    const data = {
        workspace_id: invitation.workspace_id,
        workspace_name: invitation.workspace_name,
        workspace_avatar: invitation.workspace_avatar,
        invited_by: invitation.invited_by,
        invited_by_name: invitation.invited_by_name,
        invitation_id: invitation.id,
    };

    await query(
        `INSERT INTO notifications (id, user_id, type, status, data, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6, $6)`,
        [notificationId, userId, 'workspace_invitation', 'unread', JSON.stringify(data), timestamp]
    );

    return { ...data, id: notificationId, user_id: userId, type: 'workspace_invitation', status: 'unread', created_at: timestamp };
};

/**
 * Create invitation response notification (for workspace owner)
 */
exports.createInvitationResponseNotification = async (ownerId, response) => {
    await ensureInit();
    const notificationId = uuidv4();
    const timestamp = new Date().toISOString();

    const data = {
        workspace_id: response.workspace_id,
        workspace_name: response.workspace_name,
        user_name: response.user_name,
        user_email: response.user_email,
        response_status: response.status,
    };

    await query(
        `INSERT INTO notifications (id, user_id, type, status, data, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6, $6)`,
        [notificationId, ownerId, 'invitation_response', 'unread', JSON.stringify(data), timestamp]
    );

    return { ...data, id: notificationId, user_id: ownerId, type: 'invitation_response', status: 'unread', created_at: timestamp };
};

/**
 * Get all notifications for a user
 */
exports.getUserNotifications = async (userId, limit = 50) => {
    await ensureInit();
    const result = await query(
        `SELECT id, user_id, type, status, data, created_at, updated_at
         FROM notifications
         WHERE user_id = $1
         ORDER BY created_at DESC
         LIMIT $2`,
        [userId, limit]
    );
    // Flatten data JSONB into each row for backward compat
    return (result.rows || []).map(row => ({
        id: row.id,
        user_id: row.user_id,
        type: row.type,
        status: row.status,
        created_at: row.created_at,
        updated_at: row.updated_at,
        ...(row.data || {}),
    }));
};

/**
 * Mark notification as read
 */
exports.markNotificationAsRead = async (userId, notificationId) => {
    await ensureInit();
    await query(
        `UPDATE notifications SET status = 'read', updated_at = NOW()
         WHERE id = $1 AND user_id = $2`,
        [notificationId, userId]
    );
    return true;
};

/**
 * Mark all notifications as read
 */
exports.markAllNotificationsAsRead = async (userId) => {
    await ensureInit();
    await query(
        `UPDATE notifications SET status = 'read', updated_at = NOW()
         WHERE user_id = $1 AND status = 'unread'`,
        [userId]
    );
    return true;
};

/**
 * Delete notification
 */
exports.deleteNotification = async (userId, notificationId) => {
    await ensureInit();
    await query(
        `DELETE FROM notifications WHERE id = $1 AND user_id = $2`,
        [notificationId, userId]
    );
    return true;
};

/**
 * Get unread notification count
 */
exports.getUnreadCount = async (userId) => {
    await ensureInit();
    const result = await query(
        `SELECT COUNT(*) as count FROM notifications WHERE user_id = $1 AND status = 'unread'`,
        [userId]
    );
    return parseInt(result.rows[0]?.count || '0', 10);
};

/**
 * Delete all read notifications
 */
exports.deleteReadNotifications = async (userId) => {
    await ensureInit();
    const result = await query(
        `DELETE FROM notifications WHERE user_id = $1 AND status = 'read' RETURNING id`,
        [userId]
    );
    return result.rowCount || 0;
};

/**
 * Mark all notifications as read for a user (duplicate — kept for compat)
 */
// (Handled by the markAllNotificationsAsRead above)

/**
 * Create a new message notification
 */
exports.createMessageNotification = async (userId, messageData) => {
    await ensureInit();
    const notificationId = uuidv4();
    const timestamp = new Date().toISOString();

    const data = {
        conversation_id: messageData.conversation_id,
        conversation_name: messageData.conversation_name,
        conversation_type: messageData.conversation_type,
        sender_id: messageData.sender_id,
        sender_name: messageData.sender_name,
        message_preview: messageData.content?.substring(0, 100) || '',
        message_id: messageData.message_id,
    };

    await query(
        `INSERT INTO notifications (id, user_id, type, status, data, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6, $6)`,
        [notificationId, userId, 'new_message', 'unread', JSON.stringify(data), timestamp]
    );

    return { ...data, id: notificationId, user_id: userId, type: 'new_message', status: 'unread', created_at: timestamp };
};

/**
 * Check if a user exists by email (using RDS)
 */
exports.checkUserExists = async (email) => {
    const userService = require('./userService');
    try {
        const user = await userService.getUserByEmail(email);
        return user ? { exists: true, user } : { exists: false };
    } catch (error) {
        console.error('Error checking user existence:', error);
        return { exists: false };
    }
};

/**
 * Create a file rename notification
 */
exports.createFileRenameNotification = async (userId, renameData) => {
    await ensureInit();
    const notificationId = uuidv4();
    const timestamp = new Date().toISOString();

    const data = {
        original_name: renameData.originalName,
        new_name: renameData.newName,
        file_id: renameData.fileId,
        folder_name: renameData.folderName,
        workspace_id: renameData.workspaceId,
    };

    await query(
        `INSERT INTO notifications (id, user_id, type, status, data, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6, $6)`,
        [notificationId, userId, 'file_renamed', 'unread', JSON.stringify(data), timestamp]
    );

    return { ...data, id: notificationId, user_id: userId, type: 'file_renamed', status: 'unread', created_at: timestamp };
};

/**
 * Create a notification when a user is tagged in a database row
 */
exports.createTaggedNotification = async (targetUserId, tagData) => {
    if (targetUserId === tagData.actor_id) return null;
    await ensureInit();

    const notificationId = uuidv4();
    const timestamp = new Date().toISOString();

    const data = {
        actor_id: tagData.actor_id,
        actor_name: tagData.actor_name,
        workspace_id: tagData.workspace_id,
        table_name: tagData.table_name,
        row_id: tagData.row_id,
        message: `${tagData.actor_name} tagged you in ${tagData.table_name}`,
    };

    await query(
        `INSERT INTO notifications (id, user_id, type, status, data, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6, $6)`,
        [notificationId, targetUserId, 'person_tagged', 'unread', JSON.stringify(data), timestamp]
    );

    return { ...data, id: notificationId, user_id: targetUserId, type: 'person_tagged', status: 'unread', created_at: timestamp };
};

/**
 * Generic helper to create any notification type
 */
exports.createNotification = async (userId, type, data) => {
    await ensureInit();
    const notificationId = uuidv4();
    const timestamp = new Date().toISOString();

    await query(
        `INSERT INTO notifications (id, user_id, type, status, data, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6, $6)`,
        [notificationId, userId, type, 'unread', JSON.stringify(data || {}), timestamp]
    );

    return { ...data, id: notificationId, user_id: userId, type, status: 'unread', created_at: timestamp };
};

module.exports = exports;
