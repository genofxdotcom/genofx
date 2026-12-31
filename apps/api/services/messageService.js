'use strict';
/**
 * messageService.js  -  RDS PostgreSQL implementation
 * Fully replaces the DynamoDB/DataStore stub.
 *
 * Tables (auto-created on first use via ensureInit):
 *   conversations        - DMs and channels
 *   conversation_members - per-user presence, role, unread_count
 *   messages             - all messages with soft-delete support
 */

const { query } = require('../config/db');
const { v4: uuidv4 } = require('uuid');
const generateId = () => uuidv4();

// In-memory caches (perf shortcuts, not source-of-truth)
const generalChannelCache = new Map();   // workspaceId -> conversationId
const syncedUsers = new Set();           // userIds already synced this process run

// Schema bootstrap
let _initialized = false;

async function ensureInit() {
    if (_initialized) return;
    try {
        await query(`
            CREATE TABLE IF NOT EXISTS conversations (
                id             VARCHAR(64)  PRIMARY KEY,
                type           VARCHAR(16)  NOT NULL DEFAULT 'direct',
                name           VARCHAR(255),
                description    TEXT,
                workspace_id   VARCHAR(64),
                created_by     VARCHAR(255),
                created_at     TIMESTAMPTZ  DEFAULT NOW(),
                updated_at     TIMESTAMPTZ  DEFAULT NOW()
            );
        `);
        await query(`
            CREATE TABLE IF NOT EXISTS conversation_members (
                conversation_id VARCHAR(64)  NOT NULL,
                user_id         VARCHAR(255) NOT NULL,
                role            VARCHAR(16)  DEFAULT 'member',
                joined_at       TIMESTAMPTZ  DEFAULT NOW(),
                unread_count    INT          DEFAULT 0,
                last_read_at    TIMESTAMPTZ,
                muted           BOOLEAN      DEFAULT false,
                PRIMARY KEY (conversation_id, user_id),
                FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
            );
        `);
        await query(`
            CREATE TABLE IF NOT EXISTS messages (
                id              VARCHAR(64)  PRIMARY KEY,
                conversation_id VARCHAR(64)  NOT NULL,
                sender_id       VARCHAR(255),
                content         TEXT,
                message_type    VARCHAR(32)  DEFAULT 'text',
                reply_to_id     VARCHAR(64),
                attachments     JSONB        DEFAULT '[]',
                reactions       JSONB        DEFAULT '[]',
                created_at      TIMESTAMPTZ  DEFAULT NOW(),
                deleted_at      TIMESTAMPTZ,
                FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
            );
        `);
        await query(`CREATE INDEX IF NOT EXISTS idx_conv_workspace ON conversations(workspace_id);`);
        await query(`CREATE INDEX IF NOT EXISTS idx_conv_type ON conversations(type);`);
        await query(`CREATE INDEX IF NOT EXISTS idx_cm_user ON conversation_members(user_id);`);
        await query(`CREATE INDEX IF NOT EXISTS idx_msg_conv ON messages(conversation_id, created_at DESC);`);
        await query(`CREATE INDEX IF NOT EXISTS idx_msg_sender ON messages(sender_id);`);
        _initialized = true;
        console.log('[messageService] Tables ready');
    } catch (err) {
        console.error('[messageService] ensureInit error:', err.message);
    }
}

// Helper: lookup user display info from RDS users table
async function lookupUser(userId) {
    if (!userId) return { id: userId, username: 'unknown', full_name: 'Unknown', avatar_url: null };
    try {
        const res = await query(
            `SELECT id, username, full_name, avatar_url, email FROM users WHERE id = $1 LIMIT 1`,
            [userId]
        );
        if (res.rows.length > 0) return res.rows[0];
    } catch (_) { }
    return { id: userId, username: userId.substring(0, 8), full_name: 'User', avatar_url: null };
}

// 1. initMessageTables - triggers schema creation
exports.initMessageTables = async () => {
    await ensureInit();
    console.log('[messageService] initMessageTables complete');
};

// 2. getConversations
exports.getConversations = async (userId, workspaceId = null) => {
    if (!userId) return [];
    await ensureInit();
    try {
        let sql, params;
        if (workspaceId) {
            sql = `
                SELECT c.id, c.type, c.name, c.description, c.workspace_id,
                       c.created_by, c.created_at, c.updated_at,
                       cm.unread_count, cm.muted, cm.role,
                       lm.id AS last_message_id,
                       lm.content AS last_message_content,
                       lm.sender_id AS last_message_sender_id,
                       lm.created_at AS last_message_created_at,
                       dm.other_user_id,
                       ou.username AS other_user_username,
                       ou.full_name AS other_user_full_name,
                       ou.avatar_url AS other_user_avatar_url
                FROM conversations c
                JOIN conversation_members cm ON cm.conversation_id = c.id AND cm.user_id = $1
                LEFT JOIN LATERAL (
                    SELECT m.id, m.content, m.sender_id, m.created_at
                    FROM messages m
                    WHERE m.conversation_id = c.id AND m.deleted_at IS NULL
                    ORDER BY m.created_at DESC
                    LIMIT 1
                ) lm ON true
                LEFT JOIN LATERAL (
                    SELECT cm2.user_id AS other_user_id
                    FROM conversation_members cm2
                    WHERE cm2.conversation_id = c.id AND cm2.user_id != $1
                    LIMIT 1
                ) dm ON c.type = 'direct'
                LEFT JOIN users ou ON (ou.cognito_username = dm.other_user_id OR ou.id::text = dm.other_user_id)
                WHERE c.workspace_id = $2 OR (c.type = 'direct' AND c.workspace_id IS NULL)
                ORDER BY c.updated_at DESC
            `;
            params = [userId, workspaceId];
        } else {
            sql = `
                SELECT c.id, c.type, c.name, c.description, c.workspace_id,
                       c.created_by, c.created_at, c.updated_at,
                       cm.unread_count, cm.muted, cm.role,
                       lm.id AS last_message_id,
                       lm.content AS last_message_content,
                       lm.sender_id AS last_message_sender_id,
                       lm.created_at AS last_message_created_at,
                       dm.other_user_id,
                       ou.username AS other_user_username,
                       ou.full_name AS other_user_full_name,
                       ou.avatar_url AS other_user_avatar_url
                FROM conversations c
                JOIN conversation_members cm ON cm.conversation_id = c.id AND cm.user_id = $1
                LEFT JOIN LATERAL (
                    SELECT m.id, m.content, m.sender_id, m.created_at
                    FROM messages m
                    WHERE m.conversation_id = c.id AND m.deleted_at IS NULL
                    ORDER BY m.created_at DESC
                    LIMIT 1
                ) lm ON true
                LEFT JOIN LATERAL (
                    SELECT cm2.user_id AS other_user_id
                    FROM conversation_members cm2
                    WHERE cm2.conversation_id = c.id AND cm2.user_id != $1
                    LIMIT 1
                ) dm ON c.type = 'direct'
                LEFT JOIN users ou ON (ou.cognito_username = dm.other_user_id OR ou.id::text = dm.other_user_id)
                ORDER BY c.updated_at DESC
            `;
            params = [userId];
        }
        const result = await query(sql, params);
        const conversations = result.rows.map((row) => {
            const otherUserFallbackName = row.other_user_id ? String(row.other_user_id).substring(0, 8) : null;
            const other_user = row.type === 'direct' && row.other_user_id ? {
                id: row.other_user_id,
                username: row.other_user_username || otherUserFallbackName,
                full_name: row.other_user_full_name || 'User',
                avatar_url: row.other_user_avatar_url || null,
            } : null;

            const last_message = row.last_message_id ? {
                id: row.last_message_id,
                content: row.last_message_content,
                sender_id: row.last_message_sender_id,
                created_at: row.last_message_created_at,
            } : null;

            return {
                id: row.id, type: row.type, name: row.name, description: row.description,
                workspace_id: row.workspace_id, created_by: row.created_by,
                created_at: row.created_at, updated_at: row.updated_at,
                unread_count: row.unread_count || 0, muted: row.muted || false,
                role: row.role, other_user, last_message
            };
        });
        return conversations;
    } catch (err) {
        console.error('[getConversations] Error:', err.message);
        return [];
    }
};

// 3. getConversation
exports.getConversation = async (conversationId, userId) => {
    if (!conversationId) return null;
    await ensureInit();
    try {
        const memberRes = await query(
            `SELECT role, unread_count, muted FROM conversation_members WHERE conversation_id = $1 AND user_id = $2`,
            [conversationId, userId]
        );
        if (memberRes.rows.length === 0) return null;
        const convRes = await query(`SELECT * FROM conversations WHERE id = $1`, [conversationId]);
        if (convRes.rows.length === 0) return null;
        const conv = convRes.rows[0];
        const member = memberRes.rows[0];
        let other_user = null;
        if (conv.type === 'direct') {
            const otherRes = await query(
                `SELECT user_id FROM conversation_members WHERE conversation_id = $1 AND user_id != $2 LIMIT 1`,
                [conversationId, userId]
            );
            if (otherRes.rows.length > 0) other_user = await lookupUser(otherRes.rows[0].user_id);
        }
        let workspace_name = null;
        if (conv.workspace_id) {
            try {
                const wsRes = await query(`SELECT name FROM workspaces WHERE id = $1 LIMIT 1`, [conv.workspace_id]);
                workspace_name = wsRes.rows[0]?.name || null;
            } catch (_) { }
        }
        return { ...conv, role: member.role, unread_count: member.unread_count || 0, muted: member.muted || false, other_user, workspace_name };
    } catch (err) {
        console.error('[getConversation] Error:', err.message);
        return null;
    }
};

// 4. createDM
exports.createDM = async (userId, otherUserId) => {
    await ensureInit();
    try {
        const existingRes = await query(
            `SELECT c.id FROM conversations c
             JOIN conversation_members cm1 ON cm1.conversation_id = c.id AND cm1.user_id = $1
             JOIN conversation_members cm2 ON cm2.conversation_id = c.id AND cm2.user_id = $2
             WHERE c.type = 'direct' LIMIT 1`,
            [userId, otherUserId]
        );
        if (existingRes.rows.length > 0) return await exports.getConversation(existingRes.rows[0].id, userId);
        const convId = uuidv4();
        const now = new Date().toISOString();
        await query(
            `INSERT INTO conversations (id, type, created_by, created_at, updated_at) VALUES ($1, 'direct', $2, $3, $3)`,
            [convId, userId, now]
        );
        await query(
            `INSERT INTO conversation_members (conversation_id, user_id, role, joined_at) VALUES ($1, $2, 'member', $3), ($1, $4, 'member', $3)`,
            [convId, userId, now, otherUserId]
        );
        return await exports.getConversation(convId, userId);
    } catch (err) {
        console.error('[createDM] Error:', err.message);
        throw err;
    }
};

// 5. createChannel
exports.createChannel = async (workspaceId, name, description, creatorId, memberIds = []) => {
    await ensureInit();
    try {
        const convId = uuidv4();
        const now = new Date().toISOString();
        await query(
            `INSERT INTO conversations (id, type, name, description, workspace_id, created_by, created_at, updated_at)
             VALUES ($1, 'channel', $2, $3, $4, $5, $6, $6)`,
            [convId, name, description || null, workspaceId, creatorId, now]
        );
        const allMembers = [...new Set([creatorId, ...memberIds])];
        for (const uid of allMembers) {
            const role = uid === creatorId ? 'owner' : 'member';
            await query(
                `INSERT INTO conversation_members (conversation_id, user_id, role, joined_at)
                 VALUES ($1, $2, $3, $4) ON CONFLICT (conversation_id, user_id) DO NOTHING`,
                [convId, uid, role, now]
            );
        }
        const msgId = uuidv4();
        await query(
            `INSERT INTO messages (id, conversation_id, sender_id, content, message_type, created_at)
             VALUES ($1, $2, 'system', $3, 'system', $4)`,
            [msgId, convId, `Channel #${name} was created`, now]
        );
        return await exports.getConversation(convId, creatorId);
    } catch (err) {
        console.error('[createChannel] Error:', err.message);
        throw err;
    }
};

// 6. ensureGeneralChannel
exports.ensureGeneralChannel = async (workspaceId, ownerId) => {
    if (generalChannelCache.has(workspaceId)) return generalChannelCache.get(workspaceId);
    await ensureInit();
    try {
        const res = await query(
            `SELECT id FROM conversations WHERE workspace_id = $1 AND type = 'channel' AND name = 'general' LIMIT 1`,
            [workspaceId]
        );
        if (res.rows.length > 0) {
            generalChannelCache.set(workspaceId, res.rows[0].id);
            return res.rows[0].id;
        }
        const channel = await exports.createChannel(workspaceId, 'general', 'General discussion', ownerId, [ownerId]);
        if (channel) {
            generalChannelCache.set(workspaceId, channel.id);
            return channel.id;
        }
        return null;
    } catch (err) {
        console.error('[ensureGeneralChannel] Error:', err.message);
        return null;
    }
};

// 7. syncUserToChannels
exports.syncUserToChannels = async (userId) => {
    if (syncedUsers.has(userId)) return;
    await ensureInit();
    try {
        let workspaceRows = [];
        try {
            const wsRes = await query(`SELECT workspace_id FROM workspace_members WHERE user_id = $1`, [userId]);
            workspaceRows = wsRes.rows;
        } catch (_) {
            try {
                const wsRes = await query(`SELECT id AS workspace_id FROM workspaces WHERE owner_id = $1`, [userId]);
                workspaceRows = wsRes.rows;
            } catch (_2) { }
        }
        for (const row of workspaceRows) {
            const channelId = await exports.ensureGeneralChannel(row.workspace_id, userId);
            if (channelId) {
                await query(
                    `INSERT INTO conversation_members (conversation_id, user_id, role, joined_at)
                     VALUES ($1, $2, 'member', NOW()) ON CONFLICT (conversation_id, user_id) DO NOTHING`,
                    [channelId, userId]
                );
            }
        }
        syncedUsers.add(userId);
    } catch (err) {
        console.error('[syncUserToChannels] Error:', err.message);
    }
};

// 8. getMessages
exports.getMessages = async (conversationId, userId, options = {}) => {
    await ensureInit();
    try {
        const memberRes = await query(
            `SELECT 1 FROM conversation_members WHERE conversation_id = $1 AND user_id = $2`,
            [conversationId, userId]
        );
        if (memberRes.rows.length === 0) return { messages: [], hasMore: false };
        const limit = options.limit || 50;
        const before = options.before;
        let beforeTimestamp = null;

        if (before) {
            const beforeStr = String(before);
            const looksLikeIsoTimestamp = /^\d{4}-\d{2}-\d{2}T/.test(beforeStr);

            if (looksLikeIsoTimestamp) {
                beforeTimestamp = beforeStr;
            } else {
                const cursorLookup = await query(
                    `SELECT created_at FROM messages WHERE id = $1 AND conversation_id = $2 LIMIT 1`,
                    [beforeStr, conversationId]
                );
                beforeTimestamp = cursorLookup.rows[0]?.created_at || null;
            }
        }

        let sql, params;
        if (beforeTimestamp) {
            sql = `SELECT m.id, m.conversation_id, m.sender_id, m.content, m.message_type,
                          m.reply_to_id, m.attachments, m.reactions, m.created_at, m.deleted_at
                   FROM messages m WHERE m.conversation_id = $1 AND m.deleted_at IS NULL AND m.created_at < $2
                   ORDER BY m.created_at DESC LIMIT $3`;
            params = [conversationId, beforeTimestamp, limit + 1];
        } else {
            sql = `SELECT m.id, m.conversation_id, m.sender_id, m.content, m.message_type,
                          m.reply_to_id, m.attachments, m.reactions, m.created_at, m.deleted_at
                   FROM messages m WHERE m.conversation_id = $1 AND m.deleted_at IS NULL
                   ORDER BY m.created_at DESC LIMIT $2`;
            params = [conversationId, limit + 1];
        }
        const result = await query(sql, params);
        const hasMore = result.rows.length > limit;
        const rows = hasMore ? result.rows.slice(0, limit) : result.rows;
        const senderCache = {};
        const messages = [];
        for (const row of rows.reverse()) {
            if (!senderCache[row.sender_id]) senderCache[row.sender_id] = await lookupUser(row.sender_id);
            messages.push({ ...row, sender: senderCache[row.sender_id] });
        }
        const nextCursor = messages.length > 0 ? messages[0].created_at : null;
        return { messages, hasMore, nextCursor };
    } catch (err) {
        console.error('[getMessages] Error:', err.message);
        return { messages: [], hasMore: false, nextCursor: null };
    }
};

// 9. sendMessage
exports.sendMessage = async (conversationId, senderId, content, options = {}) => {
    await ensureInit();
    try {
        const memberRes = await query(
            `SELECT 1 FROM conversation_members WHERE conversation_id = $1 AND user_id = $2`,
            [conversationId, senderId]
        );
        if (memberRes.rows.length === 0) throw new Error('Not a member of this conversation');
        const msgId = uuidv4();
        const now = new Date().toISOString();
        await query(
            `INSERT INTO messages (id, conversation_id, sender_id, content, message_type, reply_to_id, attachments, reactions, created_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
            [msgId, conversationId, senderId, content, options.messageType || 'text',
             options.replyToId || null, JSON.stringify(options.attachments || []), JSON.stringify([]), now]
        );
        await query(`UPDATE conversations SET updated_at = $1 WHERE id = $2`, [now, conversationId]);
        await query(
            `UPDATE conversation_members SET unread_count = unread_count + 1 WHERE conversation_id = $1 AND user_id != $2`,
            [conversationId, senderId]
        );
        const sender = await lookupUser(senderId);
        return {
            id: msgId, conversation_id: conversationId, sender_id: senderId, content,
            message_type: options.messageType || 'text', reply_to_id: options.replyToId || null,
            attachments: options.attachments || [], reactions: [], created_at: now, sender
        };
    } catch (err) {
        console.error('[sendMessage] Error:', err.message);
        throw err;
    }
};

// 10. markAsRead
exports.markAsRead = async (conversationId, userId) => {
    await ensureInit();
    try {
        await query(
            `UPDATE conversation_members SET unread_count = 0, last_read_at = NOW() WHERE conversation_id = $1 AND user_id = $2`,
            [conversationId, userId]
        );
        return true;
    } catch (err) {
        console.error('[markAsRead] Error:', err.message);
        return false;
    }
};

// 11. getAvailableUsers
exports.getAvailableUsers = async (userId) => {
    await ensureInit();
    try {
        let rows = [];
        try {
            const res = await query(
                `SELECT DISTINCT wm.user_id FROM workspace_members wm
                 WHERE wm.workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = $1)
                 AND wm.user_id != $1`,
                [userId]
            );
            rows = res.rows;
        } catch (_) {
            try {
                const res = await query(`SELECT DISTINCT id AS user_id FROM users WHERE id != $1 LIMIT 50`, [userId]);
                rows = res.rows;
            } catch (_2) { }
        }
        const users = [];
        for (const row of rows) users.push(await lookupUser(row.user_id));
        return users;
    } catch (err) {
        console.error('[getAvailableUsers] Error:', err.message);
        return [];
    }
};

// 12. searchUsersByUsername
exports.searchUsersByUsername = async (searchQuery, currentUserId) => {
    await ensureInit();
    try {
        const like = `%${searchQuery.toLowerCase()}%`;
        // Try matching by id first, then by sub (Cognito UUID)
        // currentUserId might be a numeric id or a Cognito sub string
        const isNumeric = /^\d+$/.test(String(currentUserId));
        const excludeClause = isNumeric
            ? `id != $1`
            : `(sub != $1 AND CAST(id AS TEXT) != $1)`;
        const res = await query(
            `SELECT id, username, full_name, avatar_url, email FROM users
             WHERE ${excludeClause} AND (LOWER(username) LIKE $2 OR LOWER(email) LIKE $2 OR LOWER(full_name) LIKE $2)
             LIMIT 10`,
            [currentUserId, like]
        );
        return res.rows;
    } catch (err) {
        console.error('[searchUsersByUsername] Error:', err.message);
        // Fallback: try without excluding current user
        try {
            const like = `%${searchQuery.toLowerCase()}%`;
            const res = await query(
                `SELECT id, username, full_name, avatar_url, email FROM users
                 WHERE LOWER(username) LIKE $1 OR LOWER(email) LIKE $1 OR LOWER(full_name) LIKE $1
                 LIMIT 10`,
                [like]
            );
            return res.rows;
        } catch (err2) {
            console.error('[searchUsersByUsername] Fallback error:', err2.message);
            return [];
        }
    }
};

// 13. deleteConversation
exports.deleteConversation = async (conversationId, userId) => {
    await ensureInit();
    try {
        const convRes = await query(`SELECT type, name, created_by FROM conversations WHERE id = $1`, [conversationId]);
        if (convRes.rows.length === 0) throw new Error('Conversation not found');
        const conv = convRes.rows[0];
        if (conv.type === 'channel' && conv.name === 'general') throw new Error('Cannot delete the #general channel.');
        const memberRes = await query(`SELECT role FROM conversation_members WHERE conversation_id = $1 AND user_id = $2`, [conversationId, userId]);
        if (memberRes.rows.length === 0) throw new Error('Not authorized');
        if (memberRes.rows[0].role !== 'owner' && conv.created_by !== userId) throw new Error('Only the channel owner can delete it');
        await query(`DELETE FROM conversations WHERE id = $1`, [conversationId]);
        for (const [wsId, cId] of generalChannelCache.entries()) {
            if (cId === conversationId) generalChannelCache.delete(wsId);
        }
        return true;
    } catch (err) {
        console.error('[deleteConversation] Error:', err.message);
        throw err;
    }
};

// 14. clearConversation
exports.clearConversation = async (conversationId, userId) => {
    await ensureInit();
    try {
        const convRes = await query(`SELECT type, name FROM conversations WHERE id = $1`, [conversationId]);
        if (convRes.rows.length === 0) throw new Error('Conversation not found');
        const conv = convRes.rows[0];
        if (conv.type === 'channel' && conv.name === 'general') throw new Error('Cannot clear the #general channel.');
        const memberRes = await query(`SELECT 1 FROM conversation_members WHERE conversation_id = $1 AND user_id = $2`, [conversationId, userId]);
        if (memberRes.rows.length === 0) throw new Error('Not a member');
        await query(`DELETE FROM messages WHERE conversation_id = $1`, [conversationId]);
        return true;
    } catch (err) {
        console.error('[clearConversation] Error:', err.message);
        throw err;
    }
};

// 15. addMember
exports.addMember = async (conversationId, userId) => {
    await ensureInit();
    try {
        await query(
            `INSERT INTO conversation_members (conversation_id, user_id, role, joined_at) VALUES ($1, $2, 'member', NOW()) ON CONFLICT (conversation_id, user_id) DO NOTHING`,
            [conversationId, userId]
        );
        return true;
    } catch (err) {
        console.error('[addMember] Error:', err.message);
        throw err;
    }
};

// 16. removeMember
exports.removeMember = async (conversationId, userId) => {
    await ensureInit();
    try {
        await query(`DELETE FROM conversation_members WHERE conversation_id = $1 AND user_id = $2`, [conversationId, userId]);
        return true;
    } catch (err) {
        console.error('[removeMember] Error:', err.message);
        throw err;
    }
};

// 17. toggleMute
exports.toggleMute = async (conversationId, userId, muted) => {
    await ensureInit();
    try {
        await query(`UPDATE conversation_members SET muted = $1 WHERE conversation_id = $2 AND user_id = $3`, [muted, conversationId, userId]);
        return true;
    } catch (err) {
        console.error('[toggleMute] Error:', err.message);
        throw err;
    }
};

// 18. addReaction
exports.addReaction = async (messageId, userId, emoji) => {
    await ensureInit();
    try {
        const res = await query(`SELECT reactions FROM messages WHERE id = $1 AND deleted_at IS NULL`, [messageId]);
        if (res.rows.length === 0) throw new Error('Message not found');
        let reactions = res.rows[0].reactions || [];
        const idx = reactions.findIndex(r => r.emoji === emoji);
        if (idx >= 0) {
            if (!reactions[idx].users.includes(userId)) {
                reactions[idx].users.push(userId);
                reactions[idx].count = reactions[idx].users.length;
            }
        } else {
            reactions.push({ emoji, users: [userId], count: 1 });
        }
        await query(`UPDATE messages SET reactions = $1 WHERE id = $2`, [JSON.stringify(reactions), messageId]);
        return reactions;
    } catch (err) {
        console.error('[addReaction] Error:', err.message);
        throw err;
    }
};

// 19. removeReaction
exports.removeReaction = async (messageId, userId, emoji) => {
    await ensureInit();
    try {
        const res = await query(`SELECT reactions FROM messages WHERE id = $1 AND deleted_at IS NULL`, [messageId]);
        if (res.rows.length === 0) throw new Error('Message not found');
        let reactions = res.rows[0].reactions || [];
        const idx = reactions.findIndex(r => r.emoji === emoji);
        if (idx >= 0) {
            reactions[idx].users = reactions[idx].users.filter(u => u !== userId);
            reactions[idx].count = reactions[idx].users.length;
            if (reactions[idx].count === 0) reactions.splice(idx, 1);
        }
        await query(`UPDATE messages SET reactions = $1 WHERE id = $2`, [JSON.stringify(reactions), messageId]);
        return reactions;
    } catch (err) {
        console.error('[removeReaction] Error:', err.message);
        throw err;
    }
};

// 20. searchMessages
exports.searchMessages = async (userId, searchQuery, limit = 20) => {
    await ensureInit();
    try {
        const like = `%${searchQuery.toLowerCase()}%`;
        const res = await query(
            `SELECT m.id, m.conversation_id, m.sender_id, m.content, m.message_type, m.created_at
             FROM messages m
             JOIN conversation_members cm ON cm.conversation_id = m.conversation_id AND cm.user_id = $1
             WHERE LOWER(m.content) LIKE $2 AND m.deleted_at IS NULL
             ORDER BY m.created_at DESC LIMIT $3`,
            [userId, like, limit]
        );
        return res.rows;
    } catch (err) {
        console.error('[searchMessages] Error:', err.message);
        return [];
    }
};

// 21. deleteMessage (soft-delete)
exports.deleteMessage = async (messageId, userId) => {
    await ensureInit();
    try {
        const res = await query(
            `UPDATE messages SET deleted_at = NOW() WHERE id = $1 AND sender_id = $2 AND deleted_at IS NULL RETURNING id`,
            [messageId, userId]
        );
        if (res.rows.length === 0) throw new Error('Message not found or not authorized');
        return true;
    } catch (err) {
        console.error('[deleteMessage] Error:', err.message);
        throw err;
    }
};

// 22. getChannelsByWorkspace
exports.getChannelsByWorkspace = async (workspaceId, userId) => {
    await ensureInit();
    try {
        const res = await query(
            `SELECT c.id, c.name, c.description, c.created_by, c.created_at, cm.role, cm.unread_count, cm.muted
             FROM conversations c
             LEFT JOIN conversation_members cm ON cm.conversation_id = c.id AND cm.user_id = $2
             WHERE c.workspace_id = $1 AND c.type = 'channel'
             ORDER BY c.name ASC`,
            [workspaceId, userId]
        );
        return res.rows;
    } catch (err) {
        console.error('[getChannelsByWorkspace] Error:', err.message);
        return [];
    }
};

// 23. updateChannel
exports.updateChannel = async (conversationId, userId, updates) => {
    await ensureInit();
    try {
        const memberRes = await query(
            `SELECT role FROM conversation_members WHERE conversation_id = $1 AND user_id = $2`,
            [conversationId, userId]
        );
        if (memberRes.rows.length === 0) throw new Error('Not a member');
        const sets = [];
        const vals = [];
        let i = 1;
        if (updates.name !== undefined)        { sets.push(`name = $${i++}`);        vals.push(updates.name); }
        if (updates.description !== undefined) { sets.push(`description = $${i++}`); vals.push(updates.description); }
        if (sets.length === 0) return true;
        sets.push(`updated_at = NOW()`);
        vals.push(conversationId);
        await query(`UPDATE conversations SET ${sets.join(', ')} WHERE id = $${i}`, vals);
        return true;
    } catch (err) {
        console.error('[updateChannel] Error:', err.message);
        throw err;
    }
};

// 24. getConversationById
exports.getConversationById = async (conversationId) => {
    await ensureInit();
    try {
        const res = await query(`SELECT * FROM conversations WHERE id = $1 LIMIT 1`, [conversationId]);
        return res.rows[0] || null;
    } catch (err) {
        console.error('[getConversationById] Error:', err.message);
        return null;
    }
};

// 25. getConversationMembers
exports.getConversationMembers = async (conversationId) => {
    await ensureInit();
    try {
        const res = await query(
            `SELECT cm.user_id, cm.role, u.id AS user_db_id, u.cognito_username
             FROM conversation_members cm
             LEFT JOIN users u ON (u.cognito_username = cm.user_id OR u.id::text = cm.user_id)
             WHERE cm.conversation_id = $1`,
            [conversationId]
        );
        return res.rows;
    } catch (err) {
        console.error('[getConversationMembers] Error:', err.message);
        return [];
    }
};
