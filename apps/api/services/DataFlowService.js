/**
 * DataFlow Service
 * 
 * Business logic for DataFlow (Kanban) plugin
 * - Board management
 * - Column operations
 * - Card CRUD with validation
 * - WIP limit enforcement
 * - Bulk operations
 * - Redis caching for performance
 */

const { log } = require('../utils/logger');
const pool = require('../config/database');
const BasePluginService = require('./BasePluginService');
const RedisService = require('./RedisService');
const s3Service = require('./s3Service');
const csvParser = require('csv-parser');
const { Readable } = require('stream');
const { Parser } = require('json2csv');

class DataFlowService extends BasePluginService {
  constructor() {
    super('dataflow');
  }

  // ============================================================================
  // BOARD OPERATIONS
  // ============================================================================

  /**
   * Create new board
   */
  async createBoard(workspaceId, userId, data) {
    const { name, description, settings = {}, visibility = 'private' } = data;

    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      // Create board
      const boardQuery = `
        INSERT INTO dataflow_boards (workspace_id, name, description, settings, visibility, created_by)
        VALUES ($1, $2, $3, $4, $5, $6)
        RETURNING *
      `;
      
      const boardResult = await client.query(boardQuery, [
        workspaceId,
        name,
        description,
        JSON.stringify(settings),
        visibility,
        userId
      ]);

      const board = boardResult.rows[0];

      // Grant owner permission
      await this.grantPermission(workspaceId, board.id, userId, 'owner', userId);

      // Create default columns
      const defaultColumns = [
        { name: 'To Do', color: '#94a3b8', position: 0 },
        { name: 'In Progress', color: '#3b82f6', position: 1 },
        { name: 'Done', color: '#22c55e', position: 2, is_done_column: true }
      ];

      for (const col of defaultColumns) {
        await client.query(
          `INSERT INTO dataflow_columns (board_id, name, color, position, is_done_column) VALUES ($1, $2, $3, $4, $5)`,
          [board.id, col.name, col.color, col.position, col.is_done_column || false]
        );
      }

      // Log activity
      await this.logActivity(workspaceId, board.id, 'create', userId);

      await client.query('COMMIT');
      
      // Fetch complete board with columns
      return await this.getBoardById(board.id, userId);
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  /**
   * Get board by ID with columns and cards count
   */
  async getBoardById(boardId, userId) {
    const query = `
      SELECT 
        b.*,
        u.username as created_by_username,
        u.avatar_url as created_by_avatar,
        COUNT(DISTINCT c.id) as total_cards,
        json_agg(
          json_build_object(
            'id', col.id,
            'name', col.name,
            'color', col.color,
            'position', col.position,
            'wip_limit', col.wip_limit,
            'is_default', col.is_default,
            'is_done_column', col.is_done_column,
            'card_count', (SELECT COUNT(*) FROM dataflow_cards WHERE column_id = col.id)
          ) ORDER BY col.position
        ) as columns
      FROM dataflow_boards b
      LEFT JOIN users u ON b.created_by = u.id
      LEFT JOIN dataflow_columns col ON b.id = col.board_id
      LEFT JOIN dataflow_cards c ON b.id = c.board_id
      WHERE b.id = $1 AND NOT b.archived
      GROUP BY b.id, u.username, u.avatar_url
    `;

    const result = await pool.query(query, [boardId]);
    
    if (result.rows.length === 0) {
      throw this.errorResponse('Board not found', 404);
    }

    const board = result.rows[0];
    
    // Filter out null columns (in case board has no columns)
    board.columns = board.columns.filter(col => col.id !== null);
    
    return board;
  }

  /**
   * Get all boards for workspace
   */
  async getBoards(workspaceId, userId, filters = {}) {
    const { archived = false, search = '' } = filters;
    
    const query = `
      SELECT 
        b.*,
        u.username as created_by_username,
        COUNT(DISTINCT c.id) as total_cards,
        COUNT(DISTINCT CASE WHEN c.completed_at IS NOT NULL THEN c.id END) as completed_cards
      FROM dataflow_boards b
      LEFT JOIN users u ON b.created_by = u.id
      LEFT JOIN dataflow_cards c ON b.id = c.board_id
      WHERE b.workspace_id = $1 
        AND b.archived = $2
        AND ($3 = '' OR b.name ILIKE $3 OR b.description ILIKE $3)
      GROUP BY b.id, u.username
      ORDER BY b.position ASC NULLS LAST, b.created_at DESC
    `;

    const searchPattern = search ? `%${search}%` : '';
    const result = await pool.query(query, [workspaceId, archived, searchPattern]);
    
    return result.rows;
  }

  /**
   * Get board permissions
   */
  async getBoardPermissions(boardId, userId) {
    const boardResult = await pool.query(
      'SELECT workspace_id FROM dataflow_boards WHERE id = $1',
      [boardId]
    );

    if (boardResult.rows.length === 0) {
      throw this.errorResponse('Board not found', 404);
    }

    const hasAccess = await this.checkPermission(
      boardResult.rows[0].workspace_id,
      boardId,
      userId,
      'viewer'
    );

    if (!hasAccess) {
      throw this.errorResponse('You do not have permission to view this board', 403);
    }

    return this.getResourcePermissions(boardId);
  }

  /**
   * Add or update board permission
   */
  async addBoardPermission(boardId, workspaceId, userId, targetUserId, role) {
    const hasAccess = await this.checkPermission(workspaceId, boardId, userId, 'owner');
    if (!hasAccess) {
      throw this.errorResponse('You do not have permission to manage board access', 403);
    }

    const memberResult = await pool.query(
      'SELECT 1 FROM workspace_members WHERE workspace_id = $1 AND user_id = $2',
      [workspaceId, targetUserId]
    );

    if (memberResult.rows.length === 0) {
      throw this.errorResponse('User is not a member of this workspace', 400);
    }

    return this.grantPermission(workspaceId, boardId, targetUserId, role, userId);
  }

  /**
   * Remove board permission
   */
  async removeBoardPermission(boardId, workspaceId, userId, targetUserId) {
    const hasAccess = await this.checkPermission(workspaceId, boardId, userId, 'owner');
    if (!hasAccess) {
      throw this.errorResponse('You do not have permission to manage board access', 403);
    }

    return this.revokePermission(workspaceId, boardId, targetUserId);
  }

  /**
   * Get board activity log
   */
  async getBoardActivity(boardId, userId, options = {}) {
    const { limit = 50, offset = 0 } = options;

    const boardResult = await pool.query(
      'SELECT workspace_id FROM dataflow_boards WHERE id = $1',
      [boardId]
    );

    if (boardResult.rows.length === 0) {
      throw this.errorResponse('Board not found', 404);
    }

    const hasAccess = await this.checkPermission(
      boardResult.rows[0].workspace_id,
      boardId,
      userId,
      'viewer'
    );

    if (!hasAccess) {
      throw this.errorResponse('You do not have permission to view this board', 403);
    }

    return this.getActivityLog(boardId, limit, offset);
  }

  /**
   * Export board activity log to CSV
   */
  async exportBoardActivityCsv(boardId, userId) {
    const activity = await this.getBoardActivity(boardId, userId, { limit: 500, offset: 0 });
    const rows = activity.map((entry) => ({
      id: entry.id,
      action: entry.action,
      actor_id: entry.actor_id,
      actor_username: entry.actor_username || '',
      target_id: entry.target_id || '',
      created_at: entry.created_at,
      ip_address: entry.ip_address || '',
      user_agent: entry.user_agent || ''
    }));

    const parser = new Parser({
      fields: ['id', 'action', 'actor_id', 'actor_username', 'target_id', 'created_at', 'ip_address', 'user_agent']
    });

    return parser.parse(rows);
  }

  /**
   * Update board
   */
  async updateBoard(boardId, userId, data) {
    const { name, description, settings, visibility } = data;
    
    const updates = [];
    const values = [];
    let paramIndex = 1;

    if (name !== undefined) {
      updates.push(`name = $${paramIndex++}`);
      values.push(name);
    }
    if (description !== undefined) {
      updates.push(`description = $${paramIndex++}`);
      values.push(description);
    }
    if (settings !== undefined) {
      updates.push(`settings = $${paramIndex++}`);
      values.push(JSON.stringify(settings));
    }
    if (visibility !== undefined) {
      updates.push(`visibility = $${paramIndex++}`);
      values.push(visibility);
    }

    if (updates.length === 0) {
      throw this.errorResponse('No fields to update', 400);
    }

    values.push(boardId);
    
    const query = `
      UPDATE dataflow_boards
      SET ${updates.join(', ')}
      WHERE id = $${paramIndex}
      RETURNING *
    `;

    const result = await pool.query(query, values);
    
    if (result.rows.length === 0) {
      throw this.errorResponse('Board not found', 404);
    }

    // Log activity
    const board = result.rows[0];
    await this.logActivity(board.workspace_id, boardId, 'update', userId, null, { fields: Object.keys(data) });

    return await this.getBoardById(boardId, userId);
  }

  /**
   * Delete board
   */
  async deleteBoard(boardId, userId) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      // Get board info first
      const boardQuery = 'SELECT * FROM dataflow_boards WHERE id = $1';
      const boardResult = await client.query(boardQuery, [boardId]);
      
      if (boardResult.rows.length === 0) {
        throw this.errorResponse('Board not found', 404);
      }

      const board = boardResult.rows[0];

      // Delete board (cascades to columns, cards, etc.)
      await client.query('DELETE FROM dataflow_boards WHERE id = $1', [boardId]);

      // Log activity
      await this.logActivity(board.workspace_id, boardId, 'delete', userId);

      await client.query('COMMIT');
      return { success: true, message: 'Board deleted successfully' };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  /**
   * Archive/Unarchive board
   */
  async archiveBoard(boardId, userId, archive = true) {
    const query = `
      UPDATE dataflow_boards
      SET archived = $1
      WHERE id = $2
      RETURNING *
    `;

    const result = await pool.query(query, [archive, boardId]);
    
    if (result.rows.length === 0) {
      throw this.errorResponse('Board not found', 404);
    }

    const board = result.rows[0];
    await this.logActivity(board.workspace_id, boardId, archive ? 'archive' : 'restore', userId);

    return board;
  }

  // ============================================================================
  // COLUMN OPERATIONS
  // ============================================================================

  /**
   * Create column
   */
  async createColumn(boardId, userId, data) {
    const { name, color = '#3B82F6', wip_limit, automation_rules = [] } = data;

    // Get max position
    const positionQuery = 'SELECT COALESCE(MAX(position), -1) + 1 as next_position FROM dataflow_columns WHERE board_id = $1';
    const positionResult = await pool.query(positionQuery, [boardId]);
    const position = positionResult.rows[0].next_position;

    const query = `
      INSERT INTO dataflow_columns (board_id, name, color, position, wip_limit, automation_rules)
      VALUES ($1, $2, $3, $4, $5, $6)
      RETURNING *
    `;

    const result = await pool.query(query, [
      boardId,
      name,
      color,
      position,
      wip_limit,
      JSON.stringify(automation_rules)
    ]);

    return result.rows[0];
  }

  /**
   * Get board analytics
   */
  async getBoardAnalytics(boardId, userId, options = {}) {
    const { days = 30 } = options;

    const boardResult = await pool.query(
      'SELECT id, workspace_id FROM dataflow_boards WHERE id = $1',
      [boardId]
    );

    if (boardResult.rows.length === 0) {
      throw this.errorResponse('Board not found', 404);
    }

    const board = boardResult.rows[0];
    const hasPermission = await this.checkPermission(
      board.workspace_id,
      boardId,
      userId,
      'viewer'
    );

    if (!hasPermission) {
      throw this.errorResponse('You do not have access to this board', 403);
    }

    const [summaryResult, byColumnResult, byPriorityResult, throughputResult, createdResult, cycleResult, leadResult] = await Promise.all([
      pool.query(
        `SELECT 
          COUNT(*)::int AS total_cards,
          COUNT(*) FILTER (WHERE completed_at IS NOT NULL)::int AS completed_cards
         FROM dataflow_cards
         WHERE board_id = $1`,
        [boardId]
      ),
      pool.query(
        `SELECT 
          col.id AS column_id,
          col.name,
          col.position,
          COUNT(card.id)::int AS count
         FROM dataflow_columns col
         LEFT JOIN dataflow_cards card ON card.column_id = col.id
         WHERE col.board_id = $1
         GROUP BY col.id, col.name, col.position
         ORDER BY col.position`,
        [boardId]
      ),
      pool.query(
        `SELECT 
          COALESCE(priority, 'none') AS priority,
          COUNT(*)::int AS count
         FROM dataflow_cards
         WHERE board_id = $1
         GROUP BY COALESCE(priority, 'none')
         ORDER BY count DESC`,
        [boardId]
      ),
      pool.query(
        `SELECT 
          DATE(completed_at) AS day,
          COUNT(*)::int AS count
         FROM dataflow_cards
         WHERE board_id = $1
           AND completed_at IS NOT NULL
           AND completed_at >= NOW() - ($2 || ' days')::interval
         GROUP BY DATE(completed_at)
         ORDER BY day`,
        [boardId, days]
      ),
      pool.query(
        `SELECT 
          DATE(created_at) AS day,
          COUNT(*)::int AS count
         FROM dataflow_cards
         WHERE board_id = $1
           AND created_at >= NOW() - ($2 || ' days')::interval
         GROUP BY DATE(created_at)
         ORDER BY day`,
        [boardId, days]
      ),
      pool.query(
        `SELECT 
          ROUND(AVG(EXTRACT(EPOCH FROM (completed_at - created_at)) / 86400)::numeric, 2) AS avg_cycle_days
         FROM dataflow_cards
         WHERE board_id = $1 AND completed_at IS NOT NULL`,
        [boardId]
      ),
      pool.query(
        `SELECT 
          ROUND(AVG(EXTRACT(EPOCH FROM (completed_at - start_date)) / 86400)::numeric, 2) AS avg_lead_days
         FROM dataflow_cards
         WHERE board_id = $1 AND completed_at IS NOT NULL AND start_date IS NOT NULL`,
        [boardId]
      )
    ]);

    const summary = summaryResult.rows[0];
    const totalCards = summary?.total_cards || 0;
    const completedCards = summary?.completed_cards || 0;

    return {
      board_id: boardId,
      period: { days },
      summary: {
        total_cards: totalCards,
        completed_cards: completedCards,
        open_cards: Math.max(0, totalCards - completedCards)
      },
      cards_by_column: byColumnResult.rows,
      cards_by_priority: byPriorityResult.rows,
      throughput_by_day: throughputResult.rows,
      created_by_day: createdResult.rows,
      avg_cycle_time_days: cycleResult.rows[0]?.avg_cycle_days || 0,
      avg_lead_time_days: leadResult.rows[0]?.avg_lead_days || 0
    };
  }

  /**
   * Update column
   */
  async updateColumn(columnId, userId, data) {
    const { name, color, wip_limit, automation_rules } = data;
    
    const updates = [];
    const values = [];
    let paramIndex = 1;

    if (name !== undefined) {
      updates.push(`name = $${paramIndex++}`);
      values.push(name);
    }
    if (color !== undefined) {
      updates.push(`color = $${paramIndex++}`);
      values.push(color);
    }
    if (wip_limit !== undefined) {
      updates.push(`wip_limit = $${paramIndex++}`);
      values.push(wip_limit);
    }
    if (automation_rules !== undefined) {
      updates.push(`automation_rules = $${paramIndex++}`);
      values.push(JSON.stringify(automation_rules));
    }

    if (updates.length === 0) {
      throw this.errorResponse('No fields to update', 400);
    }

    values.push(columnId);
    
    const query = `
      UPDATE dataflow_columns
      SET ${updates.join(', ')}
      WHERE id = $${paramIndex}
      RETURNING *
    `;

    const result = await pool.query(query, values);
    return result.rows[0];
  }

  /**
   * Delete column
   */
  async deleteColumn(columnId, userId) {
    // Check if column has cards
    const checkQuery = 'SELECT COUNT(*) as card_count FROM dataflow_cards WHERE column_id = $1';
    const checkResult = await pool.query(checkQuery, [columnId]);
    
    if (parseInt(checkResult.rows[0].card_count) > 0) {
      throw this.errorResponse('Cannot delete column with cards. Move cards first.', 400);
    }

    const query = 'DELETE FROM dataflow_columns WHERE id = $1 RETURNING *';
    const result = await pool.query(query, [columnId]);
    
    if (result.rows.length === 0) {
      throw this.errorResponse('Column not found', 404);
    }

    return { success: true, message: 'Column deleted successfully' };
  }

  /**
   * Reorder columns
   */
  async reorderColumns(boardId, userId, columnOrder) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      for (let i = 0; i < columnOrder.length; i++) {
        await client.query(
          'UPDATE dataflow_columns SET position = $1 WHERE id = $2 AND board_id = $3',
          [i, columnOrder[i], boardId]
        );
      }

      await client.query('COMMIT');
      return { success: true, message: 'Columns reordered successfully' };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  // ============================================================================
  // CARD OPERATIONS
  // ============================================================================

  /**
   * Create card
   */
  async createCard(boardId, columnId, userId, data) {
    const {
      title,
      description,
      priority = 'medium',
      assignee_id,
      due_date,
      start_date,
      tags = [],
      custom_fields = {}
    } = data;

    // Get max position in column
    const positionQuery = 'SELECT COALESCE(MAX(position), 0) + 1 as next_position FROM dataflow_cards WHERE column_id = $1';
    const positionResult = await pool.query(positionQuery, [columnId]);
    const position = positionResult.rows[0].next_position;

    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      // Create card
      const cardQuery = `
        INSERT INTO dataflow_cards (
          board_id, column_id, title, description, position, priority,
          assignee_id, due_date, start_date, tags, custom_fields, created_by
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
        RETURNING *
      `;

      const cardResult = await client.query(cardQuery, [
        boardId,
        columnId,
        title,
        description,
        position,
        priority,
        assignee_id,
        due_date,
        start_date,
        tags,
        JSON.stringify(custom_fields),
        userId
      ]);

      const card = cardResult.rows[0];

      // Log history
      await client.query(
        `INSERT INTO dataflow_card_history (card_id, changed_by, change_type, new_value)
         VALUES ($1, $2, 'created', $3)`,
        [card.id, userId, JSON.stringify(card)]
      );

      await client.query('COMMIT');
      return card;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  /**
   * Get card by ID with details
   */
  async getCardById(cardId) {
    const query = `
      SELECT 
        c.*,
        u1.username as created_by_username,
        u1.avatar_url as created_by_avatar,
        u2.username as assignee_username,
        u2.avatar_url as assignee_avatar,
        col.name as column_name,
        col.color as column_color,
        (SELECT COUNT(*) FROM dataflow_card_attachments WHERE card_id = c.id) as attachment_count,
        (SELECT COUNT(*) FROM dataflow_card_comments WHERE card_id = c.id) as comment_count
      FROM dataflow_cards c
      LEFT JOIN users u1 ON c.created_by = u1.id
      LEFT JOIN users u2 ON c.assignee_id = u2.id
      LEFT JOIN dataflow_columns col ON c.column_id = col.id
      WHERE c.id = $1
    `;

    const result = await pool.query(query, [cardId]);
    
    if (result.rows.length === 0) {
      throw this.errorResponse('Card not found', 404);
    }

    return result.rows[0];
  }

  /**
   * Get AI suggestions for a card (tags, assignee, priority)
   */
  async getCardSuggestions(cardId, userId) {
    const cardResult = await pool.query(
      'SELECT id, board_id, title, description, priority, tags FROM dataflow_cards WHERE id = $1',
      [cardId]
    );

    if (cardResult.rows.length === 0) {
      throw this.errorResponse('Card not found', 404);
    }

    const card = cardResult.rows[0];

    const boardResult = await pool.query(
      'SELECT workspace_id FROM dataflow_boards WHERE id = $1',
      [card.board_id]
    );

    if (boardResult.rows.length === 0) {
      throw this.errorResponse('Board not found', 404);
    }

    const hasPermission = await this.checkPermission(
      boardResult.rows[0].workspace_id,
      card.board_id,
      userId,
      'viewer'
    );

    if (!hasPermission) {
      throw this.errorResponse('You do not have access to this board', 403);
    }

    const text = `${card.title || ''} ${card.description || ''}`.toLowerCase();
    const tagRules = [
      { tag: 'bug', keywords: ['bug', 'error', 'issue', 'fix', 'broken', 'crash'] },
      { tag: 'urgent', keywords: ['urgent', 'asap', 'immediately', 'critical'] },
      { tag: 'feature', keywords: ['feature', 'enhancement', 'improve', 'upgrade'] },
      { tag: 'design', keywords: ['design', 'ui', 'ux', 'layout', 'style'] },
      { tag: 'backend', keywords: ['api', 'backend', 'server', 'database'] },
      { tag: 'frontend', keywords: ['frontend', 'react', 'ui', 'component'] },
      { tag: 'docs', keywords: ['docs', 'documentation', 'readme'] }
    ];

    const existingTags = new Set((card.tags || []).map(tag => String(tag).toLowerCase()));
    const suggestedTags = tagRules
      .filter(rule => rule.keywords.some(keyword => text.includes(keyword)))
      .map(rule => ({ tag: rule.tag, reason: `Matched keywords for ${rule.tag}` }))
      .filter(item => !existingTags.has(item.tag));

    let suggestedPriority = null;
    if (['urgent', 'asap', 'critical', 'immediately'].some(keyword => text.includes(keyword))) {
      suggestedPriority = 'urgent';
    } else if (text.includes('high priority') || text.includes('high')) {
      suggestedPriority = 'high';
    } else if (text.includes('low priority') || text.includes('low')) {
      suggestedPriority = 'low';
    }

    if (suggestedPriority === card.priority) {
      suggestedPriority = null;
    }

    const assigneeResult = await pool.query(
      `SELECT 
        u.id,
        u.username,
        u.avatar_url,
        COUNT(c.id)::int AS assigned_count,
        MAX(c.updated_at) AS last_assigned_at
       FROM dataflow_cards c
       JOIN users u ON c.assignee_id = u.id
       WHERE c.board_id = $1 AND c.assignee_id IS NOT NULL
       GROUP BY u.id, u.username, u.avatar_url
       ORDER BY assigned_count DESC, last_assigned_at DESC
       LIMIT 5`,
      [card.board_id]
    );

    return {
      card_id: card.id,
      board_id: card.board_id,
      suggested_tags: suggestedTags.slice(0, 5),
      suggested_assignees: assigneeResult.rows,
      suggested_priority: suggestedPriority
    };
  }

  /**
   * Update card
   */
  async updateCard(cardId, userId, data) {
    const updates = [];
    const values = [];
    let paramIndex = 1;

    const allowedFields = ['title', 'description', 'priority', 'assignee_id', 'due_date', 'start_date', 'tags', 'custom_fields'];
    
    allowedFields.forEach(field => {
      if (data[field] !== undefined) {
        updates.push(`${field} = $${paramIndex++}`);
        values.push(field === 'tags' || field === 'custom_fields' ? 
          (field === 'custom_fields' ? JSON.stringify(data[field]) : data[field]) : 
          data[field]
        );
      }
    });

    if (updates.length === 0) {
      throw this.errorResponse('No fields to update', 400);
    }

    values.push(cardId);

    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      // Get old values
      const oldCard = await client.query('SELECT * FROM dataflow_cards WHERE id = $1', [cardId]);
      const oldCardData = oldCard.rows[0];
      
      // Update card
      const query = `
        UPDATE dataflow_cards
        SET ${updates.join(', ')}
        WHERE id = $${paramIndex}
        RETURNING *
      `;

      const result = await client.query(query, values);
      const newCard = result.rows[0];

      // Log history for each changed field
      for (const field of allowedFields) {
        if (data[field] !== undefined) {
          await client.query(
            `INSERT INTO dataflow_card_history (card_id, changed_by, change_type, field_name, old_value, new_value)
             VALUES ($1, $2, 'updated', $3, $4, $5)`,
            [cardId, userId, field, JSON.stringify(oldCardData[field]), JSON.stringify(data[field])]
          );
        }
      }

      await client.query('COMMIT');

      // Send assignment notification if assignee changed
      if (data.assignee_id && data.assignee_id !== oldCardData.assignee_id) {
        const dataFlowNotificationService = require('./DataFlowNotificationService');
        const userResult = await client.query('SELECT id, username FROM users WHERE id = $1', [userId]);
        const user = userResult.rows[0];

        dataFlowNotificationService.notifyAssignment(
          cardId,
          data.assignee_id,
          newCard.board_id,
          newCard,
          userId,
          user
        ).catch(err => log.error('Error sending assignment notification', { error: err.message, stack: err.stack }));
      }

      // Trigger webhook
      try {
        const webhookService = require('./webhookService');
        webhookService.trigger(
          'card.updated',
          'dataflow_cards',
          { card: newCard, updated_by: userId, changes: data },
          { board_id: newCard.board_id, plugin: 'dataflow' }
        );
      } catch (err) {
        log.error('Webhook trigger failed', { event: 'card.updated', error: err.message || err });
      }

      return newCard;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  /**
   * Move card to different column with WIP limit check
   */
  async moveCard(cardId, targetColumnId, position, userId) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      // Get card and target column
      const cardResult = await client.query('SELECT * FROM dataflow_cards WHERE id = $1', [cardId]);
      const card = cardResult.rows[0];

      const columnResult = await client.query('SELECT * FROM dataflow_columns WHERE id = $1', [targetColumnId]);
      const targetColumn = columnResult.rows[0];

      // Check WIP limit
      if (targetColumn.wip_limit) {
        const countResult = await client.query(
          'SELECT COUNT(*) as card_count FROM dataflow_cards WHERE column_id = $1',
          [targetColumnId]
        );
        
        if (parseInt(countResult.rows[0].card_count) >= targetColumn.wip_limit) {
          throw this.errorResponse(`WIP limit (${targetColumn.wip_limit}) reached for column "${targetColumn.name}"`, 400);
        }
      }

      // Move card
      await client.query(
        'UPDATE dataflow_cards SET column_id = $1, position = $2 WHERE id = $3',
        [targetColumnId, position, cardId]
      );

      // Log history
      await client.query(
        `INSERT INTO dataflow_card_history (card_id, changed_by, change_type, field_name, old_value, new_value)
         VALUES ($1, $2, 'moved', 'column_id', $3, $4)`,
        [cardId, userId, JSON.stringify(card.column_id), JSON.stringify(targetColumnId)]
      );

      await client.query('COMMIT');
      const updatedCard = await this.getCardById(cardId);

      try {
        const webhookService = require('./webhookService');
        webhookService.trigger(
          'card.moved',
          'dataflow_cards',
          { card: updatedCard, moved_by: userId, from_column_id: card.column_id, to_column_id: targetColumnId },
          { board_id: updatedCard.board_id, plugin: 'dataflow' }
        );
      } catch (err) {
        log.error('Webhook trigger failed', { event: 'card.moved', error: err.message || err });
      }

      return updatedCard;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  /**
   * Delete card
   */
  async deleteCard(cardId, userId) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      const cardResult = await client.query('SELECT * FROM dataflow_cards WHERE id = $1', [cardId]);
      const card = cardResult.rows[0];

      // Log before delete
      await client.query(
        `INSERT INTO dataflow_card_history (card_id, changed_by, change_type, old_value)
         VALUES ($1, $2, 'deleted', $3)`,
        [cardId, userId, JSON.stringify(card)]
      );

      // Delete card (cascades to attachments, comments)
      await client.query('DELETE FROM dataflow_cards WHERE id = $1', [cardId]);

      await client.query('COMMIT');

      try {
        const webhookService = require('./webhookService');
        webhookService.trigger(
          'card.deleted',
          'dataflow_cards',
          { card, deleted_by: userId },
          { board_id: card.board_id, plugin: 'dataflow' }
        );
      } catch (err) {
        log.error('Webhook trigger failed', { event: 'card.deleted', error: err.message || err });
      }

      return { success: true, message: 'Card deleted successfully' };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  // ============================================================================
  // COMMENTS & ATTACHMENTS (PHASE 2)
  // ============================================================================

  async getCardContext(cardId) {
    const query = `
      SELECT c.id, c.board_id, b.workspace_id
      FROM dataflow_cards c
      JOIN dataflow_boards b ON c.board_id = b.id
      WHERE c.id = $1
    `;

    const result = await pool.query(query, [cardId]);
    if (result.rows.length === 0) {
      throw this.errorResponse('Card not found', 404);
    }

    return result.rows[0];
  }

  async getCommentContext(commentId) {
    const query = `
      SELECT cm.id, cm.card_id, cm.user_id, c.board_id, b.workspace_id
      FROM dataflow_card_comments cm
      JOIN dataflow_cards c ON cm.card_id = c.id
      JOIN dataflow_boards b ON c.board_id = b.id
      WHERE cm.id = $1
    `;

    const result = await pool.query(query, [commentId]);
    if (result.rows.length === 0) {
      throw this.errorResponse('Comment not found', 404);
    }

    return result.rows[0];
  }

  async getCardComments(cardId, options = {}) {
    const { limit = 50, offset = 0 } = options;
    const query = `
      SELECT cm.*, u.username, u.avatar_url
      FROM dataflow_card_comments cm
      LEFT JOIN users u ON cm.user_id = u.id
      WHERE cm.card_id = $1
      ORDER BY cm.created_at ASC
      LIMIT $2 OFFSET $3
    `;

    const result = await pool.query(query, [cardId, limit, offset]);
    return result.rows;
  }

  async addCardComment(cardId, userId, data) {
    const { content, parent_id = null, mentions = [] } = data;

    // Get card and user for notification
    const cardResult = await pool.query(
      'SELECT * FROM dataflow_cards WHERE id = $1',
      [cardId]
    );
    const card = cardResult.rows[0];

    const userResult = await pool.query(
      'SELECT id, username FROM users WHERE id = $1',
      [userId]
    );
    const user = userResult.rows[0];

    const query = `
      INSERT INTO dataflow_card_comments (card_id, user_id, content, parent_id, mentions)
      VALUES ($1, $2, $3, $4, $5)
      RETURNING *
    `;

    const result = await pool.query(query, [cardId, userId, content, parent_id, mentions]);
    const comment = result.rows[0];

    const enriched = await pool.query(
      `SELECT cm.*, u.username, u.avatar_url
       FROM dataflow_card_comments cm
       LEFT JOIN users u ON cm.user_id = u.id
       WHERE cm.id = $1`,
      [comment.id]
    );

    const commentData = enriched.rows[0];

    // Send mention notifications
    if (mentions && mentions.length > 0 && card && user) {
      const dataFlowNotificationService = require('./DataFlowNotificationService');
      dataFlowNotificationService.notifyMentions(
        { ...commentData, mentions },
        card.board_id,
        cardId,
        card,
        user
      ).catch(err => log.error('Error sending mention notifications', { error: err.message, stack: err.stack }));
    }

    try {
      const webhookService = require('./webhookService');
      webhookService.trigger(
        'comment.created',
        'dataflow_comments',
        { comment: commentData, card_id: cardId, created_by: userId },
        { board_id: card?.board_id, plugin: 'dataflow' }
      );
    } catch (err) {
      log.error('Webhook trigger failed', { event: 'comment.created', error: err.message || err });
    }

    return commentData;
  }

  async deleteCardComment(commentId, userId, force = false) {
    const query = force
      ? 'DELETE FROM dataflow_card_comments WHERE id = $1 RETURNING *'
      : 'DELETE FROM dataflow_card_comments WHERE id = $1 AND user_id = $2 RETURNING *';

    const values = force ? [commentId] : [commentId, userId];
    const result = await pool.query(query, values);

    if (result.rows.length === 0) {
      throw this.errorResponse('Comment not found or permission denied', 404);
    }

    return result.rows[0];
  }

  async getCardAttachments(cardId) {
    const query = `
      SELECT a.*, u.username, u.avatar_url
      FROM dataflow_card_attachments a
      LEFT JOIN users u ON a.uploaded_by = u.id
      WHERE a.card_id = $1
      ORDER BY a.uploaded_at DESC
    `;

    const result = await pool.query(query, [cardId]);
    const attachments = result.rows;

    const withUrls = await Promise.all(
      attachments.map(async (attachment) => {
        const download_url = await s3Service.generateDownloadUrl(attachment.s3_key);
        return { ...attachment, download_url };
      })
    );

    return withUrls;
  }

  async createCardAttachment(cardId, userId, data) {
    const { file_name, mime_type, file_size } = data;
    const fileType = file_name.includes('.') ? file_name.split('.').pop() : null;

    const upload = await s3Service.generateUploadUrl(
      String(userId),
      file_name,
      mime_type,
      file_size
    );

    const bucket = process.env.S3_BUCKET_NAME || 'genofx-user-files';

    const query = `
      INSERT INTO dataflow_card_attachments (
        card_id, file_name, file_size, file_type, mime_type, s3_key, s3_bucket, uploaded_by
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
      RETURNING *
    `;

    const result = await pool.query(query, [
      cardId,
      file_name,
      file_size,
      fileType,
      mime_type,
      upload.fileKey,
      bucket,
      userId
    ]);

    try {
      const cardContext = await this.getCardContext(cardId);
      const webhookService = require('./webhookService');
      webhookService.trigger(
        'attachment.created',
        'dataflow_attachments',
        { attachment: result.rows[0], card_id: cardId, created_by: userId },
        { board_id: cardContext.board_id, plugin: 'dataflow' }
      );
    } catch (err) {
      log.error('Webhook trigger failed', { event: 'attachment.created', error: err.message || err });
    }

    return {
      attachment: result.rows[0],
      upload_url: upload.uploadUrl,
      file_key: upload.fileKey
    };
  }

  async deleteCardAttachment(cardId, attachmentId, userId, force = false) {
    const selectQuery = `
      SELECT * FROM dataflow_card_attachments WHERE id = $1
    `;

    const attachmentResult = await pool.query(selectQuery, [attachmentId]);
    if (attachmentResult.rows.length === 0) {
      throw this.errorResponse('Attachment not found', 404);
    }

    const attachment = attachmentResult.rows[0];

    if (attachment.card_id !== cardId) {
      throw this.errorResponse('Attachment does not belong to this card', 400);
    }

    if (!force && attachment.uploaded_by !== userId) {
      throw this.errorResponse('You do not have permission to delete this attachment', 403);
    }

    await s3Service.deleteObjectByKey(attachment.s3_key, attachment.s3_bucket);

    const deleteQuery = `
      DELETE FROM dataflow_card_attachments WHERE id = $1 RETURNING *
    `;

    const result = await pool.query(deleteQuery, [attachmentId]);
    return result.rows[0];
  }

  // ============================================================================
  // IMPORT / EXPORT (PHASE 2)
  // ============================================================================

  async parseCsvText(csvText) {
    return new Promise((resolve, reject) => {
      const results = [];
      const stream = Readable.from([csvText]);

      stream
        .pipe(csvParser())
        .on('data', (data) => results.push(data))
        .on('end', () => resolve(results))
        .on('error', (error) => reject(error));
    });
  }

  async exportBoardToCsv(boardId) {
    const query = `
      SELECT 
        c.id as card_id,
        c.title,
        c.description,
        col.name as column_name,
        c.priority,
        c.assignee_id,
        c.due_date,
        c.tags,
        c.created_at
      FROM dataflow_cards c
      JOIN dataflow_columns col ON c.column_id = col.id
      WHERE c.board_id = $1
      ORDER BY col.position, c.position
    `;

    const result = await pool.query(query, [boardId]);
    const rows = result.rows.map((row) => ({
      ...row,
      tags: Array.isArray(row.tags) ? row.tags.join(', ') : ''
    }));

    const parser = new Parser({
      fields: [
        'card_id',
        'title',
        'description',
        'column_name',
        'priority',
        'assignee_id',
        'due_date',
        'tags',
        'created_at'
      ]
    });

    return parser.parse(rows);
  }

  async importBoardFromCsv(boardId, userId, csvText) {
    const rows = await this.parseCsvText(csvText);
    if (!rows.length) {
      return { imported: 0, skipped: 0, columnsCreated: 0 };
    }

    const columnsResult = await pool.query(
      'SELECT id, name FROM dataflow_columns WHERE board_id = $1',
      [boardId]
    );

    const columnMap = new Map(
      columnsResult.rows.map((col) => [col.name.toLowerCase(), col.id])
    );

    let columnsCreated = 0;
    let imported = 0;
    let skipped = 0;

    for (const row of rows) {
      const title = (row.title || '').trim();
      if (!title) {
        skipped += 1;
        continue;
      }

      const columnName = (row.column_name || 'To Do').trim();
      const columnKey = columnName.toLowerCase();
      let columnId = columnMap.get(columnKey);

      if (!columnId) {
        const created = await this.createColumn(boardId, userId, { name: columnName });
        columnId = created.id;
        columnMap.set(columnKey, columnId);
        columnsCreated += 1;
      }

      const tags = row.tags
        ? row.tags.split(',').map((tag) => tag.trim()).filter(Boolean)
        : [];

      await this.createCard(boardId, columnId, userId, {
        title,
        description: row.description || null,
        priority: row.priority || 'medium',
        assignee_id: row.assignee_id ? parseInt(row.assignee_id, 10) : undefined,
        due_date: row.due_date || undefined,
        tags
      });

      imported += 1;
    }

    return { imported, skipped, columnsCreated };
  }

  /**
   * Get cards for board with filters
   */
  async getCards(boardId, filters = {}) {
    const { column_id, assignee_id, priority, tags, search, completed } = filters;
    
    let query = `
      SELECT 
        c.*,
        u1.username as created_by_username,
        u2.username as assignee_username,
        u2.avatar_url as assignee_avatar,
        col.name as column_name,
        col.color as column_color
      FROM dataflow_cards c
      LEFT JOIN users u1 ON c.created_by = u1.id
      LEFT JOIN users u2 ON c.assignee_id = u2.id
      LEFT JOIN dataflow_columns col ON c.column_id = col.id
      WHERE c.board_id = $1
    `;

    const values = [boardId];
    let paramIndex = 2;

    if (column_id) {
      query += ` AND c.column_id = $${paramIndex++}`;
      values.push(column_id);
    }

    if (assignee_id) {
      query += ` AND c.assignee_id = $${paramIndex++}`;
      values.push(assignee_id);
    }

    if (priority) {
      query += ` AND c.priority = $${paramIndex++}`;
      values.push(priority);
    }

    if (tags && tags.length > 0) {
      query += ` AND c.tags && $${paramIndex++}`;
      values.push(tags);
    }

    if (search) {
      query += ` AND (c.title ILIKE $${paramIndex} OR c.description ILIKE $${paramIndex})`;
      values.push(`%${search}%`);
      paramIndex++;
    }

    if (completed !== undefined) {
      query += completed ? ` AND c.completed_at IS NOT NULL` : ` AND c.completed_at IS NULL`;
    }

    query += ' ORDER BY c.position ASC';

    const result = await pool.query(query, values);
    return result.rows;
  }
}

module.exports = new DataFlowService();
