/**
 * DataFlow Controller
 * 
 * HTTP handlers for DataFlow (Kanban) API endpoints
 * - Board management
 * - Column operations
 * - Card CRUD
 * - Bulk operations
 * - Search and filters
 */

const DataFlowService = require('../services/DataFlowService');

class DataFlowController {
  // ============================================================================
  // BOARD ENDPOINTS
  // ============================================================================

  /**
   * POST /api/dataflow/boards
   * Create new board
   */
  async createBoard(req, res, next) {
    try {
      const { workspaceId } = req.user;
      const userId = req.user.id;

      const board = await DataFlowService.createBoard(workspaceId, userId, req.body);
      
      res.status(201).json({
        success: true,
        data: board
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /api/dataflow/boards
   * Get all boards for workspace
   */
  async getBoards(req, res, next) {
    try {
      const { workspaceId } = req.user;
      const userId = req.user.id;
      const { archived, search } = req.query;

      const boards = await DataFlowService.getBoards(workspaceId, userId, {
        archived: archived === 'true',
        search
      });
      
      res.json({
        success: true,
        data: boards,
        count: boards.length
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /api/dataflow/boards/:id
   * Get board by ID
   */
  async getBoardById(req, res, next) {
    try {
      const { id } = req.params;
      const userId = req.user.id;

      const board = await DataFlowService.getBoardById(id, userId);
      
      res.json({
        success: true,
        data: board
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /api/dataflow/boards/:id/analytics
   * Get board analytics
   */
  async getBoardAnalytics(req, res, next) {
    try {
      const { id } = req.params;
      const userId = req.user.id;
      const { days } = req.query;

      const analytics = await DataFlowService.getBoardAnalytics(id, userId, {
        days: days ? parseInt(days, 10) : 30
      });

      res.json({
        success: true,
        data: analytics
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * PATCH /api/dataflow/boards/:id
   * Update board
   */
  async updateBoard(req, res, next) {
    try {
      const { id } = req.params;
      const userId = req.user.id;

      // Check permission
      const hasPermission = await DataFlowService.checkPermission(
        req.user.workspaceId,
        id,
        userId,
        'editor'
      );

      if (!hasPermission) {
        return res.status(403).json({
          success: false,
          message: 'You do not have permission to edit this board'
        });
      }

      const board = await DataFlowService.updateBoard(id, userId, req.body);
      
      res.json({
        success: true,
        data: board
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /api/dataflow/boards/:id/permissions
   */
  async getBoardPermissions(req, res, next) {
    try {
      const { id } = req.params;
      const userId = req.user.id;
      const permissions = await DataFlowService.getBoardPermissions(id, userId);
      res.json({ success: true, data: permissions });
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /api/dataflow/boards/:id/permissions
   */
  async addBoardPermission(req, res, next) {
    try {
      const { id } = req.params;
      const userId = req.user.id;
      const { user_id, role } = req.body;

      const board = await DataFlowService.getBoardById(id, userId);
      const permission = await DataFlowService.addBoardPermission(
        id,
        board.workspace_id,
        userId,
        user_id,
        role
      );

      res.status(201).json({ success: true, data: permission });
    } catch (error) {
      next(error);
    }
  }

  /**
   * DELETE /api/dataflow/boards/:id/permissions/:userId
   */
  async removeBoardPermission(req, res, next) {
    try {
      const { id, userId: targetUserId } = req.params;
      const userId = req.user.id;
      const board = await DataFlowService.getBoardById(id, userId);

      await DataFlowService.removeBoardPermission(
        id,
        board.workspace_id,
        userId,
        parseInt(targetUserId, 10)
      );

      res.json({ success: true, message: 'Permission removed' });
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /api/dataflow/boards/:id/activity
   */
  async getBoardActivity(req, res, next) {
    try {
      const { id } = req.params;
      const userId = req.user.id;
      const { limit, offset } = req.query;

      const activity = await DataFlowService.getBoardActivity(id, userId, {
        limit: limit ? parseInt(limit, 10) : 50,
        offset: offset ? parseInt(offset, 10) : 0
      });

      res.json({ success: true, data: activity });
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /api/dataflow/boards/:id/activity/export
   */
  async exportBoardActivity(req, res, next) {
    try {
      const { id } = req.params;
      const userId = req.user.id;

      const csv = await DataFlowService.exportBoardActivityCsv(id, userId);
      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', `attachment; filename=dataflow-activity-${id}.csv`);
      res.send(csv);
    } catch (error) {
      next(error);
    }
  }

  /**
   * DELETE /api/dataflow/boards/:id
   * Delete board
   */
  async deleteBoard(req, res, next) {
    try {
      const { id } = req.params;
      const userId = req.user.id;

      // Check permission
      const hasPermission = await DataFlowService.checkPermission(
        req.user.workspaceId,
        id,
        userId,
        'owner'
      );

      if (!hasPermission) {
        return res.status(403).json({
          success: false,
          message: 'Only board owners can delete boards'
        });
      }

      const result = await DataFlowService.deleteBoard(id, userId);
      
      res.json(result);
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /api/dataflow/boards/:id/archive
   * Archive board
   */
  async archiveBoard(req, res, next) {
    try {
      const { id } = req.params;
      const userId = req.user.id;

      const board = await DataFlowService.archiveBoard(id, userId, true);
      
      res.json({
        success: true,
        data: board
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /api/dataflow/boards/:id/restore
   * Restore archived board
   */
  async restoreBoard(req, res, next) {
    try {
      const { id } = req.params;
      const userId = req.user.id;

      const board = await DataFlowService.archiveBoard(id, userId, false);
      
      res.json({
        success: true,
        data: board
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /api/dataflow/boards/:id/permissions
   * Get board permissions
   */
  async getBoardPermissions(req, res, next) {
    try {
      const { id } = req.params;

      const permissions = await DataFlowService.getResourcePermissions(id);
      
      res.json({
        success: true,
        data: permissions
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /api/dataflow/boards/:id/permissions
   * Grant permission to user
   */
  async grantBoardPermission(req, res, next) {
    try {
      const { id } = req.params;
      const userId = req.user.id;
      const { user_id, role, expires_at } = req.body;

      // Check if requester is owner
      const hasPermission = await DataFlowService.checkPermission(
        req.user.workspaceId,
        id,
        userId,
        'owner'
      );

      if (!hasPermission) {
        return res.status(403).json({
          success: false,
          message: 'Only board owners can grant permissions'
        });
      }

      const permission = await DataFlowService.grantPermission(
        req.user.workspaceId,
        id,
        user_id,
        role,
        userId,
        expires_at
      );
      
      res.status(201).json({
        success: true,
        data: permission
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * DELETE /api/dataflow/boards/:id/permissions/:userId
   * Revoke permission
   */
  async revokeBoardPermission(req, res, next) {
    try {
      const { id, userId: targetUserId } = req.params;
      const userId = req.user.id;

      // Check if requester is owner
      const hasPermission = await DataFlowService.checkPermission(
        req.user.workspaceId,
        id,
        userId,
        'owner'
      );

      if (!hasPermission) {
        return res.status(403).json({
          success: false,
          message: 'Only board owners can revoke permissions'
        });
      }

      await DataFlowService.revokePermission(req.user.workspaceId, id, parseInt(targetUserId));
      
      res.json({
        success: true,
        message: 'Permission revoked successfully'
      });
    } catch (error) {
      next(error);
    }
  }

  // ============================================================================
  // COLUMN ENDPOINTS
  // ============================================================================

  /**
   * POST /api/dataflow/boards/:boardId/columns
   * Create column
   */
  async createColumn(req, res, next) {
    try {
      const { boardId } = req.params;
      const userId = req.user.id;

      const column = await DataFlowService.createColumn(boardId, userId, req.body);
      
      res.status(201).json({
        success: true,
        data: column
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * PATCH /api/dataflow/columns/:id
   * Update column
   */
  async updateColumn(req, res, next) {
    try {
      const { id } = req.params;
      const userId = req.user.id;

      const column = await DataFlowService.updateColumn(id, userId, req.body);
      
      res.json({
        success: true,
        data: column
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * DELETE /api/dataflow/columns/:id
   * Delete column
   */
  async deleteColumn(req, res, next) {
    try {
      const { id } = req.params;
      const userId = req.user.id;

      const result = await DataFlowService.deleteColumn(id, userId);
      
      res.json(result);
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /api/dataflow/boards/:boardId/columns/reorder
   * Reorder columns
   */
  async reorderColumns(req, res, next) {
    try {
      const { boardId } = req.params;
      const userId = req.user.id;
      const { column_order } = req.body;

      const result = await DataFlowService.reorderColumns(boardId, userId, column_order);
      
      res.json(result);
    } catch (error) {
      next(error);
    }
  }

  // ============================================================================
  // CARD ENDPOINTS
  // ============================================================================

  /**
   * POST /api/dataflow/boards/:boardId/cards
   * Create card
   */
  async createCard(req, res, next) {
    try {
      const { boardId } = req.params;
      const { column_id } = req.body;
      const userId = req.user.id;

      if (!column_id) {
        return res.status(400).json({
          success: false,
          message: 'column_id is required'
        });
      }

      const card = await DataFlowService.createCard(boardId, column_id, userId, req.body);
      
      res.status(201).json({
        success: true,
        data: card
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /api/dataflow/boards/:boardId/cards
   * Get all cards for board
   */
  async getCards(req, res, next) {
    try {
      const { boardId } = req.params;
      const { column_id, assignee_id, priority, tags, search, completed } = req.query;

      const cards = await DataFlowService.getCards(boardId, {
        column_id,
        assignee_id: assignee_id ? parseInt(assignee_id) : undefined,
        priority,
        tags: tags ? tags.split(',') : undefined,
        search,
        completed: completed === 'true' ? true : completed === 'false' ? false : undefined
      });
      
      res.json({
        success: true,
        data: cards,
        count: cards.length
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /api/dataflow/cards/:id
   * Get card by ID
   */
  async getCardById(req, res, next) {
    try {
      const { id } = req.params;

      const card = await DataFlowService.getCardById(id);
      
      res.json({
        success: true,
        data: card
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /api/dataflow/cards/:id/ai-suggestions
   * Get AI suggestions for card
   */
  async getCardSuggestions(req, res, next) {
    try {
      const { id } = req.params;
      const userId = req.user.id;

      const suggestions = await DataFlowService.getCardSuggestions(id, userId);

      res.json({
        success: true,
        data: suggestions
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * PATCH /api/dataflow/cards/:id
   * Update card
   */
  async updateCard(req, res, next) {
    try {
      const { id } = req.params;
      const userId = req.user.id;

      const card = await DataFlowService.updateCard(id, userId, req.body);
      
      res.json({
        success: true,
        data: card
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /api/dataflow/cards/:id/move
   * Move card to different column
   */
  async moveCard(req, res, next) {
    try {
      const { id } = req.params;
      const userId = req.user.id;
      const { column_id, position } = req.body;

      if (!column_id || position === undefined) {
        return res.status(400).json({
          success: false,
          message: 'column_id and position are required'
        });
      }

      const card = await DataFlowService.moveCard(id, column_id, position, userId);
      
      res.json({
        success: true,
        data: card
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * DELETE /api/dataflow/cards/:id
   * Delete card
   */
  async deleteCard(req, res, next) {
    try {
      const { id } = req.params;
      const userId = req.user.id;

      const result = await DataFlowService.deleteCard(id, userId);
      
      res.json(result);
    } catch (error) {
      next(error);
    }
  }

  // ============================================================================
  // COMMENTS & ATTACHMENTS (PHASE 2)
  // ============================================================================

  /**
   * GET /api/dataflow/cards/:id/comments
   */
  async getCardComments(req, res, next) {
    try {
      const { id } = req.params;
      const userId = req.user.id;
      const { limit, offset } = req.query;

      const context = await DataFlowService.getCardContext(id);
      const hasPermission = await DataFlowService.checkPermission(
        context.workspace_id,
        context.board_id,
        userId,
        'viewer'
      );

      if (!hasPermission) {
        return res.status(403).json({
          success: false,
          message: 'You do not have permission to view comments'
        });
      }

      const comments = await DataFlowService.getCardComments(id, {
        limit: limit ? parseInt(limit, 10) : undefined,
        offset: offset ? parseInt(offset, 10) : undefined
      });

      res.json({
        success: true,
        data: comments,
        count: comments.length
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /api/dataflow/cards/:id/comments
   */
  async addCardComment(req, res, next) {
    try {
      const { id } = req.params;
      const userId = req.user.id;

      const context = await DataFlowService.getCardContext(id);
      const hasPermission = await DataFlowService.checkPermission(
        context.workspace_id,
        context.board_id,
        userId,
        'commenter'
      );

      if (!hasPermission) {
        return res.status(403).json({
          success: false,
          message: 'You do not have permission to comment on this card'
        });
      }

      const comment = await DataFlowService.addCardComment(id, userId, req.body);

      await DataFlowService.logActivity(
        context.workspace_id,
        context.board_id,
        'comment_added',
        userId,
        id,
        { comment_id: comment.id }
      );

      res.status(201).json({
        success: true,
        data: comment
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * DELETE /api/dataflow/cards/:cardId/comments/:commentId
   */
  async deleteCardComment(req, res, next) {
    try {
      const { commentId } = req.params;
      const userId = req.user.id;

      const context = await DataFlowService.getCommentContext(commentId);
      const canModerate = await DataFlowService.checkPermission(
        context.workspace_id,
        context.board_id,
        userId,
        'editor'
      );

      const deleted = await DataFlowService.deleteCardComment(commentId, userId, canModerate);

      await DataFlowService.logActivity(
        context.workspace_id,
        context.board_id,
        'comment_deleted',
        userId,
        context.card_id,
        { comment_id: deleted.id }
      );

      res.json({
        success: true,
        data: deleted
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /api/dataflow/cards/:id/attachments
   */
  async getCardAttachments(req, res, next) {
    try {
      const { id } = req.params;
      const userId = req.user.id;

      const context = await DataFlowService.getCardContext(id);
      const hasPermission = await DataFlowService.checkPermission(
        context.workspace_id,
        context.board_id,
        userId,
        'viewer'
      );

      if (!hasPermission) {
        return res.status(403).json({
          success: false,
          message: 'You do not have permission to view attachments'
        });
      }

      const attachments = await DataFlowService.getCardAttachments(id);

      res.json({
        success: true,
        data: attachments,
        count: attachments.length
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /api/dataflow/cards/:id/attachments
   */
  async createCardAttachment(req, res, next) {
    try {
      const { id } = req.params;
      const userId = req.user.id;

      const context = await DataFlowService.getCardContext(id);
      const hasPermission = await DataFlowService.checkPermission(
        context.workspace_id,
        context.board_id,
        userId,
        'editor'
      );

      if (!hasPermission) {
        return res.status(403).json({
          success: false,
          message: 'You do not have permission to upload attachments'
        });
      }

      const result = await DataFlowService.createCardAttachment(id, userId, req.body);

      await DataFlowService.logActivity(
        context.workspace_id,
        context.board_id,
        'attachment_added',
        userId,
        id,
        { attachment_id: result.attachment.id }
      );

      res.status(201).json({
        success: true,
        data: result
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * DELETE /api/dataflow/cards/:cardId/attachments/:attachmentId
   */
  async deleteCardAttachment(req, res, next) {
    try {
      const { attachmentId } = req.params;
      const userId = req.user.id;

      const { cardId } = req.params;
      const context = await DataFlowService.getCardContext(cardId);
      const canModerate = await DataFlowService.checkPermission(
        context.workspace_id,
        context.board_id,
        userId,
        'editor'
      );

      const deleted = await DataFlowService.deleteCardAttachment(cardId, attachmentId, userId, canModerate);

      await DataFlowService.logActivity(
        context.workspace_id,
        context.board_id,
        'attachment_deleted',
        userId,
        cardId,
        { attachment_id: deleted.id }
      );

      res.json({
        success: true,
        data: deleted
      });
    } catch (error) {
      next(error);
    }
  }

  // ============================================================================
  // IMPORT / EXPORT (PHASE 2)
  // ============================================================================

  /**
   * GET /api/dataflow/boards/:boardId/export
   */
  async exportBoard(req, res, next) {
    try {
      const { boardId } = req.params;
      const userId = req.user.id;

      const board = await DataFlowService.getBoardById(boardId, userId);
      const hasPermission = await DataFlowService.checkPermission(
        board.workspace_id,
        boardId,
        userId,
        'viewer'
      );

      if (!hasPermission) {
        return res.status(403).json({
          success: false,
          message: 'You do not have permission to export this board'
        });
      }

      const csv = await DataFlowService.exportBoardToCsv(boardId);

      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', `attachment; filename="dataflow-${boardId}.csv"`);
      res.send(csv);
    } catch (error) {
      next(error);
    }
  }

  /**
   * POST /api/dataflow/boards/:boardId/import
   */
  async importBoard(req, res, next) {
    try {
      const { boardId } = req.params;
      const userId = req.user.id;
      const { csv } = req.body;

      if (!csv) {
        return res.status(400).json({
          success: false,
          message: 'CSV payload is required'
        });
      }

      const board = await DataFlowService.getBoardById(boardId, userId);
      const hasPermission = await DataFlowService.checkPermission(
        board.workspace_id,
        boardId,
        userId,
        'editor'
      );

      if (!hasPermission) {
        return res.status(403).json({
          success: false,
          message: 'You do not have permission to import into this board'
        });
      }

      const result = await DataFlowService.importBoardFromCsv(boardId, userId, csv);

      res.json({
        success: true,
        data: result
      });
    } catch (error) {
      next(error);
    }
  }

  /**
   * GET /api/dataflow/boards/:boardId/activity
   * Get activity log for board
   */
  async getBoardActivity(req, res, next) {
    try {
      const { boardId } = req.params;
      const { limit = 50, offset = 0 } = req.query;
      const activities = await DataFlowService.getActivityLog(
        boardId,
        parseInt(limit),
        parseInt(offset)
      );
      
      res.json({
        success: true,
        data: activities,
        count: activities.length
      });
    } catch (error) {
      next(error);
    }
  }
}

module.exports = new DataFlowController();
