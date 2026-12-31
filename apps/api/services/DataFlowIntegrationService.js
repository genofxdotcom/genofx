/**
 * DataFlow Integration Service
 * 
 * Hooks DataFlow into real-time updates, caching, and notifications
 */

const { log } = require('../utils/logger');
const RedisService = require('./RedisService');

class DataFlowIntegrationService {
  /**
   * Initialize DataFlow with real-time capabilities
   */
  static async initialize(io, pool) {
    log.info('Initializing DataFlow integration with real-time support');

    // Connect Redis if available
    const redisConnected = await RedisService.connect();
    if (!redisConnected) {
      log.warn('Redis not available - DataFlow real-time features disabled');
    }

    // Initialize WebSocket handlers for DataFlow
    this.initializeWebSocketHandlers(io);

    log.info('DataFlow integration initialized');
  }

  /**
   * Initialize WebSocket handlers for DataFlow
   */
  static initializeWebSocketHandlers(io) {
    io.on('connection', (socket) => {
      // Board updates
      socket.on('dataflow:subscribe_board', async (boardId) => {
        socket.join(`dataflow:board:${boardId}`);
        log.debug('Socket subscribed to DataFlow board', { socketId: socket.id, boardId });
      });

      socket.on('dataflow:unsubscribe_board', (boardId) => {
        socket.leave(`dataflow:board:${boardId}`);
        log.debug('Socket unsubscribed from DataFlow board', { socketId: socket.id, boardId });
      });

      // Card updates
      socket.on('dataflow:card_updated', (data) => {
        const { boardId, cardId, changes } = data;
        // Broadcast to all users on this board
        io.to(`dataflow:board:${boardId}`).emit('dataflow:card_updated', {
          cardId,
          changes,
          timestamp: new Date().toISOString()
        });
        // Clear cache
        RedisService.delete(RedisService.getCardsCacheKey(boardId));
      });

      socket.on('dataflow:card_moved', (data) => {
        const { boardId, cardId, columnId, position } = data;
        io.to(`dataflow:board:${boardId}`).emit('dataflow:card_moved', {
          cardId,
          columnId,
          position,
          timestamp: new Date().toISOString()
        });
      });

      // Column updates
      socket.on('dataflow:column_updated', (data) => {
        const { boardId } = data;
        io.to(`dataflow:board:${boardId}`).emit('dataflow:column_updated', data);
        RedisService.delete(RedisService.getColumnsCacheKey(boardId));
      });

      // Board updates
      socket.on('dataflow:board_updated', (data) => {
        const { boardId } = data;
        io.to(`dataflow:board:${boardId}`).emit('dataflow:board_updated', data);
        RedisService.delete(RedisService.getBoardCacheKey(boardId));
      });
    });
  }

  /**
   * Cache board with TTL
   */
  static async cacheBoard(boardId, board, ttlSeconds = 300) {
    return RedisService.set(
      RedisService.getBoardCacheKey(boardId),
      board,
      ttlSeconds
    );
  }

  /**
   * Get cached board
   */
  static async getCachedBoard(boardId) {
    return RedisService.get(RedisService.getBoardCacheKey(boardId));
  }

  /**
   * Cache cards with TTL
   */
  static async cacheCards(boardId, cards, ttlSeconds = 300) {
    return RedisService.set(
      RedisService.getCardsCacheKey(boardId),
      cards,
      ttlSeconds
    );
  }

  /**
   * Get cached cards
   */
  static async getCachedCards(boardId) {
    return RedisService.get(RedisService.getCardsCacheKey(boardId));
  }

  /**
   * Invalidate board cache
   */
  static async invalidateBoardCache(boardId) {
    await RedisService.delete(RedisService.getBoardCacheKey(boardId));
    await RedisService.delete(RedisService.getCardsCacheKey(boardId));
    await RedisService.delete(RedisService.getColumnsCacheKey(boardId));
  }

  /**
   * Publish board update for real-time sync
   */
  static async publishBoardUpdate(io, boardId, action, data) {
    io.to(`dataflow:board:${boardId}`).emit('dataflow:update', {
      action,
      data,
      timestamp: new Date().toISOString()
    });

    // Also publish to Redis for cross-server communication
    await RedisService.publishBoardUpdate(boardId, action, data);
  }

  /**
   * Notify users on board about change
   */
  static async notifyBoardUsers(io, boardId, notification) {
    io.to(`dataflow:board:${boardId}`).emit('dataflow:notification', {
      ...notification,
      timestamp: new Date().toISOString()
    });
  }
}

module.exports = DataFlowIntegrationService;
