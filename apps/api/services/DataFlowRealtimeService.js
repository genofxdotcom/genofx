/**
 * DataFlow Real-time Synchronization Service
 * Handles WebSocket events for real-time board updates
 */

const { log } = require('../utils/logger');

// Store active board connections: boardId -> Set of socket IDs
const boardConnections = new Map();

/**
 * Initialize DataFlow real-time handlers
 * @param {import('socket.io').Server} io - Socket.IO server instance
 */
function initDataFlowRealtimeHandlers(io) {
    io.on('connection', (socket) => {
        const userId = socket.userId;

        // Join a board's real-time room
        socket.on('dataflow:joinBoard', (boardId) => {
            if (!boardId) {
                socket.emit('dataflow:error', { message: 'boardId is required' });
                return;
            }

            socket.join(`dataflow:${boardId}`);
            
            // Track connection
            if (!boardConnections.has(boardId)) {
                boardConnections.set(boardId, new Set());
            }
            boardConnections.get(boardId).add(socket.id);

            log.debug('User joined DataFlow board', { userId, boardId, socketId: socket.id });
            
            // Notify others that user joined
            socket.to(`dataflow:${boardId}`).emit('dataflow:userJoined', {
                userId,
                timestamp: new Date().toISOString()
            });
        });

        // Leave a board's real-time room
        socket.on('dataflow:leaveBoard', (boardId) => {
            socket.leave(`dataflow:${boardId}`);
            
            if (boardConnections.has(boardId)) {
                boardConnections.get(boardId).delete(socket.id);
                if (boardConnections.get(boardId).size === 0) {
                    boardConnections.delete(boardId);
                }
            }

            log.debug('User left DataFlow board', { userId, boardId, socketId: socket.id });
            
            // Notify others that user left
            socket.to(`dataflow:${boardId}`).emit('dataflow:userLeft', {
                userId,
                timestamp: new Date().toISOString()
            });
        });

        // Card moved (drag-drop)
        socket.on('dataflow:cardMoved', (data) => {
            const { boardId, cardId, fromColumnId, toColumnId, position } = data;

            if (!boardId || !cardId) {
                socket.emit('dataflow:error', { message: 'boardId and cardId are required' });
                return;
            }

            // Broadcast to all users viewing this board (except sender)
            socket.to(`dataflow:${boardId}`).emit('dataflow:cardMoved', {
                cardId,
                fromColumnId,
                toColumnId,
                position,
                movedBy: userId,
                timestamp: new Date().toISOString()
            });

            log.debug('Card moved in real-time', { cardId, boardId, fromColumnId, toColumnId, userId });
        });

        // Card updated (title, description, etc.)
        socket.on('dataflow:cardUpdated', (data) => {
            const { boardId, cardId, updates } = data;

            if (!boardId || !cardId) {
                socket.emit('dataflow:error', { message: 'boardId and cardId are required' });
                return;
            }

            // Broadcast to all users viewing this board
            socket.to(`dataflow:${boardId}`).emit('dataflow:cardUpdated', {
                cardId,
                updates,
                updatedBy: userId,
                timestamp: new Date().toISOString()
            });

            log.debug('Card updated in real-time', { cardId, boardId });
        });

        // New card created
        socket.on('dataflow:cardCreated', (data) => {
            const { boardId, card } = data;

            if (!boardId || !card) {
                socket.emit('dataflow:error', { message: 'boardId and card are required' });
                return;
            }

            // Broadcast to all users viewing this board
            socket.to(`dataflow:${boardId}`).emit('dataflow:cardCreated', {
                card,
                createdBy: userId,
                timestamp: new Date().toISOString()
            });

            log.debug('Card created in real-time', { boardId });
        });

        // Card deleted
        socket.on('dataflow:cardDeleted', (data) => {
            const { boardId, cardId } = data;

            if (!boardId || !cardId) {
                socket.emit('dataflow:error', { message: 'boardId and cardId are required' });
                return;
            }

            // Broadcast to all users viewing this board
            socket.to(`dataflow:${boardId}`).emit('dataflow:cardDeleted', {
                cardId,
                deletedBy: userId,
                timestamp: new Date().toISOString()
            });

            log.debug('Card deleted in real-time', { cardId, boardId });
        });

        // Column created
        socket.on('dataflow:columnCreated', (data) => {
            const { boardId, column } = data;

            if (!boardId || !column) {
                socket.emit('dataflow:error', { message: 'boardId and column are required' });
                return;
            }

            socket.to(`dataflow:${boardId}`).emit('dataflow:columnCreated', {
                column,
                createdBy: userId,
                timestamp: new Date().toISOString()
            });

            log.debug('Column created in real-time', { boardId });
        });

        // Column updated
        socket.on('dataflow:columnUpdated', (data) => {
            const { boardId, columnId, updates } = data;

            if (!boardId || !columnId) {
                socket.emit('dataflow:error', { message: 'boardId and columnId are required' });
                return;
            }

            socket.to(`dataflow:${boardId}`).emit('dataflow:columnUpdated', {
                columnId,
                updates,
                updatedBy: userId,
                timestamp: new Date().toISOString()
            });

            log.debug('Column updated in real-time', { columnId, boardId });
        });

        // Comment added
        socket.on('dataflow:commentAdded', (data) => {
            const { boardId, cardId, comment } = data;

            if (!boardId || !cardId || !comment) {
                socket.emit('dataflow:error', { message: 'boardId, cardId, and comment are required' });
                return;
            }

            socket.to(`dataflow:${boardId}`).emit('dataflow:commentAdded', {
                cardId,
                comment,
                addedBy: userId,
                timestamp: new Date().toISOString()
            });

            log.debug('Comment added in real-time', { cardId, boardId });
        });

        // Attachment added
        socket.on('dataflow:attachmentAdded', (data) => {
            const { boardId, cardId, attachment } = data;

            if (!boardId || !cardId || !attachment) {
                socket.emit('dataflow:error', { message: 'boardId, cardId, and attachment are required' });
                return;
            }

            socket.to(`dataflow:${boardId}`).emit('dataflow:attachmentAdded', {
                cardId,
                attachment,
                addedBy: userId,
                timestamp: new Date().toISOString()
            });

            log.debug('Attachment added in real-time', { cardId, boardId });
        });

        // Bulk cards moved
        socket.on('dataflow:bulkCardsMoved', (data) => {
            const { boardId, cardIds, targetColumnId } = data;

            if (!boardId || !cardIds || !targetColumnId) {
                socket.emit('dataflow:error', { message: 'boardId, cardIds, and targetColumnId are required' });
                return;
            }

            socket.to(`dataflow:${boardId}`).emit('dataflow:bulkCardsMoved', {
                cardIds,
                targetColumnId,
                movedBy: userId,
                timestamp: new Date().toISOString()
            });

            log.debug('Bulk cards moved in real-time', { cardCount: cardIds.length, boardId });
        });

        // Bulk cards deleted
        socket.on('dataflow:bulkCardsDeleted', (data) => {
            const { boardId, cardIds } = data;

            if (!boardId || !cardIds) {
                socket.emit('dataflow:error', { message: 'boardId and cardIds are required' });
                return;
            }

            socket.to(`dataflow:${boardId}`).emit('dataflow:bulkCardsDeleted', {
                cardIds,
                deletedBy: userId,
                timestamp: new Date().toISOString()
            });

            log.debug('Bulk cards deleted in real-time', { cardCount: cardIds.length, boardId });
        });

        // Disconnect handler
        socket.on('disconnect', () => {
            log.debug('User disconnected from real-time', { userId, socketId: socket.id });

            // Clean up board connections
            for (const [boardId, sockets] of boardConnections) {
                if (sockets.has(socket.id)) {
                    sockets.delete(socket.id);
                    if (sockets.size === 0) {
                        boardConnections.delete(boardId);
                    } else {
                        // Notify remaining users
                        io.to(`dataflow:${boardId}`).emit('dataflow:userLeft', {
                            userId,
                            timestamp: new Date().toISOString()
                        });
                    }
                }
            }
        });
    });
}

/**
 * Broadcast a data flow event to all users in a board
 * @param {import('socket.io').Server} io - Socket.IO server instance
 * @param {string} boardId - Board ID
 * @param {string} eventName - Event name (e.g., 'dataflow:cardMoved')
 * @param {object} data - Event data
 */
function broadcastToBoard(io, boardId, eventName, data) {
    io.to(`dataflow:${boardId}`).emit(eventName, {
        ...data,
        timestamp: new Date().toISOString()
    });
}

/**
 * Get active users in a board
 * @param {string} boardId - Board ID
 * @returns {number} Number of active connections
 */
function getActiveBoardUsers(boardId) {
    return boardConnections.has(boardId) ? boardConnections.get(boardId).size : 0;
}

module.exports = {
    initDataFlowRealtimeHandlers,
    broadcastToBoard,
    getActiveBoardUsers
};
