const messageService = require('../services/messageService');

/**
 * Helper: Get user ID from request (Cognito sub)
 */
const getUserId = (req) => req.user.sub;

/**
 * Get all conversations for the current user
 * GET /api/messages/conversations
 */
exports.getConversations = async (req, res) => {
    try {
        const userId = getUserId(req);
        console.log(`[API] getConversations called. User ID: ${userId}, Workspace Filter: ${req.query.workspaceId}`);

        // Sync User to Channels (Ensure they are in #general)
        try {
            await messageService.syncUserToChannels(userId);
            console.log(`[API] Channel sync completed for User ID: ${userId}`);
        } catch (syncError) {
            console.error(`[API] Channel sync warning: ${syncError.message}`);
        }

        // Get Conversations
        const conversations = await messageService.getConversations(userId, req.query.workspaceId);
        console.log(`[API] getConversations returning ${conversations.length} items for User ID: ${userId}`);
        res.json({ conversations });
    } catch (error) {
        console.error('[API] getConversations error:', error);
        res.status(500).json({ message: error.message });
    }
};

/**
 * Get a single conversation with details
 * GET /api/messages/conversations/:id
 */
exports.getConversation = async (req, res) => {
    try {
        const userId = getUserId(req);
        const conversation = await messageService.getConversation(req.params.id, userId);
        if (!conversation) {
            return res.status(404).json({ message: 'Conversation not found or access denied' });
        }
        res.json({ conversation });
    } catch (error) {
        console.error('Get conversation error:', error);
        res.status(500).json({ message: 'Failed to get conversation' });
    }
};

/**
 * Create or get existing DM with a user
 * POST /api/messages/conversations/dm
 * Body: { userId: string }
 */
exports.createDM = async (req, res) => {
    try {
        const { userId: otherUserId } = req.body;
        if (!otherUserId) {
            return res.status(400).json({ message: 'userId is required' });
        }

        const userId = getUserId(req);
        const conversation = await messageService.createDM(userId, otherUserId);
        res.json({ conversation });
    } catch (error) {
        console.error('Create DM error:', error);
        res.status(500).json({ message: 'Failed to create DM' });
    }
};

/**
 * Create a new channel
 * POST /api/messages/conversations/channel
 * Body: { workspaceId, name, description?, memberIds? }
 */
exports.createChannel = async (req, res) => {
    try {
        const { workspaceId, name, description, memberIds } = req.body;
        if (!workspaceId || !name) {
            return res.status(400).json({ message: 'workspaceId and name are required' });
        }

        const userId = getUserId(req);
        const conversation = await messageService.createChannel(
            workspaceId,
            name,
            description || '',
            userId,
            memberIds || []
        );
        res.json({ conversation });
    } catch (error) {
        console.error('Create channel error:', error);
        res.status(500).json({ message: 'Failed to create channel' });
    }
};

/**
 * Get messages for a conversation (paginated)
 * GET /api/messages/conversations/:id/messages?limit=50&before=messageId
 */
exports.getMessages = async (req, res) => {
    try {
        const userId = getUserId(req);
        const { limit = 50, before } = req.query;
        const result = await messageService.getMessages(req.params.id, userId, {
            limit: Math.min(parseInt(limit) || 50, 100),
            before: before || null
        });

        // Source of Truth: Inject is_own flag based on secure authentication
        // This guarantees alignment correctness regardless of ID format quirks
        result.messages = result.messages.map((m, idx) => {
            const isOwn = String(m.sender_id).trim() === String(userId).trim();

            // Debug log for the first few mismatched messages to help diagnose
            if (!isOwn && idx < 5) {
                console.log(`[Backend Alignment Debug] Message ${m.id}: sender('${m.sender_id}') vs user('${userId}') -> Match: ${isOwn}`);
            }

            return {
                ...m,
                is_own: isOwn
            };
        });

        res.json(result);
    } catch (error) {
        console.error('Get messages error:', error);
        res.status(500).json({ message: error.message || 'Failed to get messages' });
    }
};

/**
 * Send a message
 * POST /api/messages/conversations/:id/messages
 * Body: { content, messageType?, attachments?, replyToId? }
 */
exports.sendMessage = async (req, res) => {
    try {
        const { content, messageType, attachments, replyToId } = req.body;
        if (!content && (!attachments || attachments.length === 0)) {
            return res.status(400).json({ message: 'Content or attachments required' });
        }

        const userId = getUserId(req);
        const conversationId = req.params.id;

        // FIX: messageService.sendMessage expects (conversationId, senderId, content, options)
        // where options is an object, NOT positional args
        const message = await messageService.sendMessage(
            conversationId,
            userId,
            content || '',
            {
                messageType: messageType || 'text',
                attachments: attachments || [],
                replyToId: replyToId || null
            }
        );

        // --- Real-time Broadcast ---
        try {
            const io = req.app.get('io');
            if (io) {
                // FIX: Use getUserFromRDS (RDS-compatible) instead of legacy getUserBySub (DynamoDB)
                const userService = require('../services/userService');
                const senderProfile = await userService.getUserFromRDS(userId)
                    || await userService.getUserById(userId);

                // Build enriched message with sender profile for broadcast
                const enrichedMessage = {
                    ...message,
                    sender: senderProfile ? {
                        id: senderProfile.id,
                        username: senderProfile.username,
                        full_name: senderProfile.full_name,
                        avatar_url: senderProfile.avatar_url
                    } : message.sender, // fallback to sender from messageService
                    is_own: false // Recipients will see is_own=false; sender gets is_own=true from REST response
                };

                // Broadcast to specific conversation room
                io.to(`conversation:${conversationId}`).emit('newMessage', enrichedMessage);
                console.log(`[API] Broadcasted message ${message.id} to room conversation:${conversationId}`);
            }
        } catch (socketError) {
            console.error('[API] Socket broadcast failed:', socketError);
            // Don't fail the request just because socket failed
        }
        // ---------------------------

        res.json({ message: { ...message, is_own: true } });
    } catch (error) {
        console.error('Send message error:', error);
        res.status(500).json({ message: 'Failed to send message' });
    }
};

/**
 * Edit a message
 * PUT /api/messages/:id
 * Body: { content }
 */
exports.editMessage = async (req, res) => {
    try {
        const { content } = req.body;
        if (!content) {
            return res.status(400).json({ message: 'Content is required' });
        }

        const userId = getUserId(req);
        // TODO: implement for RDS
        res.json({ success: true, message: 'Edit not yet implemented' });
    } catch (error) {
        console.error('Edit message error:', error);
        res.status(500).json({ message: 'Failed to edit message' });
    }
};

/**
 * Delete a message
 * DELETE /api/messages/:id
 */
exports.deleteMessage = async (req, res) => {
    try {
        const userId = getUserId(req);
        // TODO: implement for RDS
        res.json({ success: true });
    } catch (error) {
        console.error('Delete message error:', error);
        res.status(500).json({ message: 'Failed to delete message' });
    }
};

/**
 * Add reaction to a message
 * POST /api/messages/:id/reactions
 * Body: { emoji }
 */
exports.addReaction = async (req, res) => {
    try {
        const { emoji } = req.body;
        if (!emoji) {
            return res.status(400).json({ message: 'Emoji is required' });
        }

        const userId = getUserId(req);
        await messageService.addReaction(req.params.id, userId, emoji);
        res.json({ success: true });
    } catch (error) {
        console.error('Add reaction error:', error);
        res.status(500).json({ message: 'Failed to add reaction' });
    }
};

/**
 * Remove reaction from a message
 * DELETE /api/messages/:id/reactions/:emoji
 */
exports.removeReaction = async (req, res) => {
    try {
        const userId = getUserId(req);
        await messageService.removeReaction(req.params.id, userId, req.params.emoji);
        res.json({ success: true });
    } catch (error) {
        console.error('Remove reaction error:', error);
        res.status(500).json({ message: 'Failed to remove reaction' });
    }
};

/**
 * Mark conversation as read
 * POST /api/messages/conversations/:id/read
 */
exports.markAsRead = async (req, res) => {
    try {
        const userId = getUserId(req);
        await messageService.markAsRead(req.params.id, userId);
        res.json({ success: true });
    } catch (error) {
        console.error('Mark as read error:', error);
        res.status(500).json({ message: 'Failed to mark as read' });
    }
};

/**
 * Search messages
 * GET /api/messages/search?q=query&limit=20
 */
exports.searchMessages = async (req, res) => {
    try {
        const { q, limit = 20 } = req.query;
        if (!q || q.trim().length < 2) {
            return res.status(400).json({ message: 'Search query must be at least 2 characters' });
        }

        const userId = getUserId(req);
        const results = await messageService.searchMessages(userId, q.trim(), Math.min(parseInt(limit) || 20, 50));
        res.json({ results });
    } catch (error) {
        console.error('Search messages error:', error);
        res.status(500).json({ message: 'Failed to search messages' });
    }
};

/**
 * Get available users for DM
 * GET /api/messages/users
 */
exports.getAvailableUsers = async (req, res) => {
    try {
        const userId = getUserId(req);
        console.log('[API] getAvailableUsers called. User ID:', userId);
        const users = await messageService.getAvailableUsers(userId);
        res.json({ users });
    } catch (error) {
        console.error('Get available users error:', error);
        res.status(500).json({ message: 'Failed to get users' });
    }
};

/**
 * Add member to channel
 * POST /api/messages/conversations/:id/members
 * Body: { userId }
 */
exports.addMember = async (req, res) => {
    try {
        const { userId: targetUserId } = req.body;
        if (!targetUserId) {
            return res.status(400).json({ message: 'userId is required' });
        }

        await messageService.addMember(req.params.id, targetUserId);
        res.json({ success: true });
    } catch (error) {
        console.error('Add member error:', error);
        res.status(500).json({ message: error.message || 'Failed to add member' });
    }
};

/**
 * Remove member from channel
 * DELETE /api/messages/conversations/:id/members/:userId
 */
exports.removeMember = async (req, res) => {
    try {
        await messageService.removeMember(req.params.id, req.params.userId);
        res.json({ success: true });
    } catch (error) {
        console.error('Remove member error:', error);
        res.status(500).json({ message: error.message || 'Failed to remove member' });
    }
};

/**
 * Leave a conversation
 * POST /api/messages/conversations/:id/leave
 */
exports.leaveConversation = async (req, res) => {
    try {
        const userId = getUserId(req);
        await messageService.removeMember(req.params.id, userId);
        res.json({ success: true });
    } catch (error) {
        console.error('Leave conversation error:', error);
        res.status(500).json({ message: 'Failed to leave conversation' });
    }
};

/**
 * Mute/unmute conversation
 * POST /api/messages/conversations/:id/mute
 * Body: { muted: boolean }
 */
exports.toggleMute = async (req, res) => {
    try {
        const { muted } = req.body;
        const userId = getUserId(req);
        await messageService.toggleMute(req.params.id, userId, !!muted);
        res.json({ success: true, muted: !!muted });
    } catch (error) {
        console.error('Toggle mute error:', error);
        res.status(500).json({ message: 'Failed to toggle mute' });
    }
};

/**
 * Delete conversation
 * DELETE /api/messages/conversations/:id
 */
exports.deleteConversation = async (req, res) => {
    try {
        const userId = getUserId(req);
        await messageService.deleteConversation(req.params.id, userId);
        res.json({ success: true });
    } catch (error) {
        console.error('Delete conversation error:', error);
        res.status(500).json({ message: 'Failed to delete conversation' });
    }
};

/**
 * Clear conversation messages
 * DELETE /api/messages/conversations/:id/messages
 */
exports.clearConversation = async (req, res) => {
    try {
        const userId = getUserId(req);
        await messageService.clearConversation(req.params.id, userId);
        res.json({ success: true });
    } catch (error) {
        console.error('Clear conversation error:', error);
        res.status(500).json({ message: 'Failed to clear conversation' });
    }
};

/**
 * Search users by username for starting new DM
 * GET /api/messages/users/search?q=username
 */
exports.searchUsersByUsername = async (req, res) => {
    try {
        const { q } = req.query;
        const userId = getUserId(req);

        if (!q || q.trim().length < 1) {
            return res.json({ users: [] });
        }

        console.log('[API] searchUsersByUsername called. Query:', q, 'User ID:', userId);
        const users = await messageService.searchUsersByUsername(q.trim(), userId);
        res.json({ users });
    } catch (error) {
        console.error('Search users error:', error);
        res.status(500).json({ message: 'Failed to search users' });
    }
};
