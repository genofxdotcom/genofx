/**
 * Socket.IO event handlers for real-time messaging
 */
const jwt = require('jsonwebtoken');
const messageService = require('./messageService');

const getSocketJwtSecret = () => process.env.AUTH_JWT_SECRET || process.env.SESSION_SECRET || process.env.JWT_SECRET;

// Store active connections: userId -> Set of socket IDs
const userConnections = new Map();

/**
 * Initialize Socket.IO handlers
 * @param {import('socket.io').Server} io - Socket.IO server instance
 */
function initSocketHandlers(io) {
    // Authentication middleware
    io.use((socket, next) => {
        const token = socket.handshake.auth?.token || socket.handshake.query?.token;

        if (!token) {
            return next(new Error('Authentication required'));
        }

        try {
            const secret = getSocketJwtSecret();
            if (!secret) {
                return next(new Error('Socket auth secret is not configured'));
            }

            const decoded = jwt.verify(token, secret);
            if (!decoded || !decoded.sub) {
                return next(new Error('Invalid token'));
            }

            socket.userId = decoded.sub;
            socket.userEmail = decoded.email;
            next();
        } catch (error) {
            console.error('Socket auth error:', error);
            next(new Error('Authentication failed'));
        }
    });

    io.on('connection', (socket) => {
        const userId = socket.userId;
        console.log(`User ${userId} connected via WebSocket (socket: ${socket.id})`);

        // Track connection
        if (!userConnections.has(userId)) {
            userConnections.set(userId, new Set());
        }
        userConnections.get(userId).add(socket.id);

        // Broadcast user online status
        socket.broadcast.emit('presence', { userId, status: 'online' });

        // Join user's personal room for direct notifications
        socket.join(`user:${userId}`);

        // Handle joining conversation rooms
        socket.on('joinConversation', (conversationId) => {
            socket.join(`conversation:${conversationId}`);
            console.log(`User ${userId} joined conversation:${conversationId}`);
        });

        // Handle leaving conversation rooms
        socket.on('leaveConversation', (conversationId) => {
            socket.leave(`conversation:${conversationId}`);
            console.log(`User ${userId} left conversation:${conversationId}`);
        });

        // Handle sending messages
        socket.on('sendMessage', async (data) => {
            const { conversationId, content, messageType = 'text', attachments = [], replyToId } = data;

            if (!conversationId || !content) {
                socket.emit('error', { message: 'conversationId and content are required' });
                return;
            }

            try {
                // Get user ID from database based on Cognito sub
                const userService = require('./userService');
                const user = await userService.getUserFromRDS(userId);

                if (!user) {
                    socket.emit('error', { message: 'User not found' });
                    return;
                }

                // Save message to database
                const message = await messageService.sendMessage(
                    conversationId,
                    userId,
                    content,
                    {
                        messageType,
                        attachments,
                        replyToId,
                    }
                );

                // Enrich message with sender info
                const enrichedMessage = {
                    ...message,
                    sender: {
                        id: user.id,
                        username: user.username,
                        full_name: user.full_name,
                        avatar_url: user.avatar_url
                    }
                };

                // Broadcast to all users in the conversation
                io.to(`conversation:${conversationId}`).emit('newMessage', enrichedMessage);

                // Create and broadcast notifications to conversation members (except sender)
                try {
                    const notificationService = require('./notificationService');
                    const conversation = await messageService.getConversationById(conversationId);
                    const members = await messageService.getConversationMembers(conversationId);

                    for (const member of members) {
                        // Skip sender
                        if (String(member.user_id) === String(userId)) continue;

                        const recipientId = member.user_id;
                        if (!recipientId) continue;

                        // Create notification
                        const notification = await notificationService.createMessageNotification(
                            recipientId,
                            {
                                conversation_id: conversationId,
                                conversation_name: conversation?.name || 'Direct Message',
                                conversation_type: conversation?.type,
                                sender_id: userId,
                                sender_name: user.full_name || user.username,
                                content: content,
                                message_id: message.id
                            }
                        );

                        // Broadcast notification to user
                        io.to(`user:${recipientId}`).emit('notification', notification);
                    }
                } catch (notifError) {
                    console.error('Error creating message notifications:', notifError);
                }

                // Also acknowledge to sender
                socket.emit('messageSent', { success: true, message: enrichedMessage });
            } catch (error) {
                console.error('Error sending message:', error);
                socket.emit('error', { message: 'Failed to send message' });
            }
        });

        // Handle typing indicators
        socket.on('typing', (data) => {
            const { conversationId, isTyping } = data;
            socket.to(`conversation:${conversationId}`).emit('typing', {
                userId,
                conversationId,
                isTyping
            });
        });

        // Handle message read receipts
        socket.on('markRead', async (data) => {
            const { conversationId } = data;
            try {
                const userService = require('./userService');
                const user = await userService.getUserFromRDS(userId);
                if (user) {
                    await messageService.markAsRead(conversationId, user.id);
                    socket.to(`conversation:${conversationId}`).emit('messagesRead', {
                        conversationId,
                        userId: user.id
                    });
                }
            } catch (error) {
                console.error('Error marking as read:', error);
            }
        });

        // Handle message reactions
        socket.on('addReaction', async (data) => {
            const { messageId, emoji, conversationId } = data;
            try {
                const userService = require('./userService');
                const user = await userService.getUserFromRDS(userId);
                if (user) {
                    await messageService.addReaction(messageId, user.id, emoji);
                    io.to(`conversation:${conversationId}`).emit('reactionAdded', {
                        messageId,
                        userId: user.id,
                        emoji
                    });
                }
            } catch (error) {
                console.error('Error adding reaction:', error);
            }
        });

        // Handle message deletion
        socket.on('deleteMessage', async (data) => {
            const { messageId, conversationId } = data;
            try {
                const userService = require('./userService');
                const user = await userService.getUserFromRDS(userId);
                if (user) {
                    const success = await messageService.deleteMessage(messageId, user.id);
                    if (success) {
                        io.to(`conversation:${conversationId}`).emit('messageDeleted', {
                            messageId,
                            conversationId
                        });
                    }
                }
            } catch (error) {
                console.error('Error deleting message:', error);
            }
        });

        // Handle disconnection
        socket.on('disconnect', () => {
            console.log(`User ${userId} disconnected (socket: ${socket.id})`);

            // Remove from tracking
            if (userConnections.has(userId)) {
                userConnections.get(userId).delete(socket.id);
                if (userConnections.get(userId).size === 0) {
                    userConnections.delete(userId);
                    // Broadcast offline status only if no connections remain
                    socket.broadcast.emit('presence', { userId, status: 'offline' });
                }
            }
        });

        // ============================================
        // WORKFLOW EXECUTION HANDLERS
        // ============================================

        // Subscribe to workflow execution updates
        socket.on('subscribeWorkflow', (data) => {
            const { workflowId, runId } = data;
            if (workflowId) {
                socket.join(`workflow:${workflowId}`);
                console.log(`User ${userId} subscribed to workflow:${workflowId}`);
            }
            if (runId) {
                socket.join(`run:${runId}`);
                console.log(`User ${userId} subscribed to run:${runId}`);
            }
        });

        // Unsubscribe from workflow updates
        socket.on('unsubscribeWorkflow', (data) => {
            const { workflowId, runId } = data;
            if (workflowId) {
                socket.leave(`workflow:${workflowId}`);
            }
            if (runId) {
                socket.leave(`run:${runId}`);
            }
        });
    });

    console.log('Socket.IO handlers initialized');
}

/**
 * Send a message to a specific user across all their connections
 */
function sendToUser(io, userId, event, data) {
    io.to(`user:${userId}`).emit(event, data);
}

/**
 * Broadcast to all members of a conversation
 */
function broadcastToConversation(io, conversationId, event, data) {
    io.to(`conversation:${conversationId}`).emit(event, data);
}

/**
 * Get online status for a list of users
 */
function getOnlineUsers() {
    return Array.from(userConnections.keys());
}

// ============================================
// WORKFLOW BROADCAST FUNCTIONS
// ============================================

/**
 * Broadcast workflow run started event
 */
function broadcastRunStarted(io, workflowId, runId, data) {
    io.to(`workflow:${workflowId}`).emit('runStarted', { workflowId, runId, ...data });
}

/**
 * Broadcast node execution started
 */
function broadcastNodeStarted(io, workflowId, runId, nodeId, data = {}) {
    io.to(`workflow:${workflowId}`).emit('nodeStarted', { workflowId, runId, nodeId, ...data });
    io.to(`run:${runId}`).emit('nodeStarted', { workflowId, runId, nodeId, ...data });
}

/**
 * Broadcast node execution completed
 */
function broadcastNodeCompleted(io, workflowId, runId, nodeId, data = {}) {
    io.to(`workflow:${workflowId}`).emit('nodeCompleted', { workflowId, runId, nodeId, ...data });
    io.to(`run:${runId}`).emit('nodeCompleted', { workflowId, runId, nodeId, ...data });
}

/**
 * Broadcast node execution failed
 */
function broadcastNodeFailed(io, workflowId, runId, nodeId, error) {
    const payload = { workflowId, runId, nodeId, error: error?.message || 'Unknown error' };
    io.to(`workflow:${workflowId}`).emit('nodeFailed', payload);
    io.to(`run:${runId}`).emit('nodeFailed', payload);
}

/**
 * Broadcast workflow run completed
 */
function broadcastRunCompleted(io, workflowId, runId, result) {
    const payload = { workflowId, runId, status: 'completed', ...result };
    io.to(`workflow:${workflowId}`).emit('runCompleted', payload);
    io.to(`run:${runId}`).emit('runCompleted', payload);
}

/**
 * Broadcast workflow run failed
 */
function broadcastRunFailed(io, workflowId, runId, error) {
    const payload = { workflowId, runId, status: 'failed', error: error?.message || 'Unknown error' };
    io.to(`workflow:${workflowId}`).emit('runFailed', payload);
    io.to(`run:${runId}`).emit('runFailed', payload);
}

/**
 * Broadcast execution log
 */
function broadcastLog(io, workflowId, runId, log) {
    io.to(`run:${runId}`).emit('executionLog', { workflowId, runId, log });
}

module.exports = {
    initSocketHandlers,
    sendToUser,
    broadcastToConversation,
    getOnlineUsers,
    // Workflow functions
    broadcastRunStarted,
    broadcastNodeStarted,
    broadcastNodeCompleted,
    broadcastNodeFailed,
    broadcastRunCompleted,
    broadcastRunFailed,
    broadcastLog
};
