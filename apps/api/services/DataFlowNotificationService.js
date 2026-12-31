/**
 * DataFlow Notifications Service
 * 
 * Handles notifications for:
 * - @mentions in comments
 * - Card assignments
 * - Due date reminders
 * - Card updates by others
 */

const { log } = require('../utils/logger');
const { pool } = require('../config/db');
const { v4: uuidv4 } = require('uuid');

class DataFlowNotificationService {
  /**
   * Send notification to user
   * @param {number} userId - Target user ID
   * @param {string} type - Notification type (mention|assignment|due_date|card_update)
   * @param {string} boardId - Board ID
   * @param {string} cardId - Card ID (if applicable)
   * @param {string} title - Notification title
   * @param {string} description - Notification description
   * @param {object} metadata - Additional data (actor_id, mentions, etc.)
   */
  async sendNotification(userId, type, boardId, cardId, title, description, metadata = {}) {
    try {
      const query = `
        INSERT INTO dataflow_notifications 
        (id, user_id, type, board_id, card_id, title, description, metadata, read, created_at)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, false, NOW())
        RETURNING *;
      `;

      const notificationId = uuidv4();
      const result = await pool.query(query, [
        notificationId,
        userId,
        type,
        boardId,
        cardId,
        title,
        description,
        JSON.stringify(metadata)
      ]);

      return result.rows[0];
    } catch (error) {
      log.error('Error sending DataFlow notification', { 
        userId, 
        type, 
        boardId, 
        cardId, 
        error: error.message, 
        stack: error.stack 
      });
      throw error;
    }
  }

  /**
   * Send mention notification to mentioned users
   * @param {object} comment - Comment object with mentions array
   * @param {string} boardId - Board ID
   * @param {string} cardId - Card ID
   * @param {object} card - Card data for title
   * @param {object} user - User who posted comment
   */
  async notifyMentions(comment, boardId, cardId, card, user) {
    try {
      if (!comment.mentions || comment.mentions.length === 0) return;

      for (const mentionedUserId of comment.mentions) {
        if (mentionedUserId === user.id) continue; // Don't notify self

        await this.sendNotification(
          mentionedUserId,
          'mention',
          boardId,
          cardId,
          `${user.username} mentioned you`,
          `in comment on "${card.title}"`,
          {
            actor_id: user.id,
            actor_username: user.username,
            comment_id: comment.id,
            card_title: card.title
          }
        );
      }
    } catch (error) {
      log.error('Error notifying mentions', { error: error.message, stack: error.stack });
    }
  }

  /**
   * Send assignment notification
   * @param {string} cardId - Card ID
   * @param {number} assigneeId - User ID being assigned
   * @param {string} boardId - Board ID
   * @param {object} card - Card data
   * @param {number} assignedById - User who assigned
   * @param {object} assignedByUser - User object who assigned
   */
  async notifyAssignment(cardId, assigneeId, boardId, card, assignedById, assignedByUser) {
    try {
      if (assigneeId === assignedById) return; // Self-assignment

      await this.sendNotification(
        assigneeId,
        'assignment',
        boardId,
        cardId,
        `${assignedByUser.username} assigned you`,
        `to "${card.title}"`,
        {
          actor_id: assignedById,
          actor_username: assignedByUser.username,
          card_title: card.title,
          priority: card.priority
        }
      );
    } catch (error) {
      log.error('Error notifying assignment', { cardId, assigneeId, error: error.message, stack: error.stack });
    }
  }

  /**
   * Send due date reminder
   * @param {string} boardId - Board ID
   * @param {string} cardId - Card ID
   * @param {object} card - Card data
   * @param {object} user - User object
   * @param {string} type - 'due_soon' | 'overdue'
   */
  async notifyDueDate(boardId, cardId, card, user, type = 'due_soon') {
    try {
      const daysUntilDue = Math.ceil(
        (new Date(card.due_date) - new Date()) / (1000 * 60 * 60 * 24)
      );

      let title = type === 'overdue' ? 'Task overdue' : `Task due in ${daysUntilDue} days`;
      let description = `"${card.title}" is ${type === 'overdue' ? 'overdue' : `due on ${new Date(card.due_date).toLocaleDateString()}`}`;

      await this.sendNotification(
        user.id,
        type === 'overdue' ? 'due_overdue' : 'due_soon',
        boardId,
        cardId,
        title,
        description,
        {
          due_date: card.due_date,
          days_until_due: daysUntilDue,
          card_title: card.title,
          priority: card.priority
        }
      );
    } catch (error) {
      log.error('Error notifying due date', { boardId, cardId, error: error.message, stack: error.stack });
    }
  }

  /**
   * Send card update notification (for watched cards or mentions)
   * @param {string} boardId - Board ID
   * @param {string} cardId - Card ID
   * @param {object} card - Card data
   * @param {number} userId - User to notify
   * @param {string} changeType - 'moved|updated|completed'
   * @param {object} updatedBy - User who made change
   * @param {object} changes - Changed fields
   */
  async notifyCardUpdate(boardId, cardId, card, userId, changeType, updatedBy, changes = {}) {
    try {
      let title, description;

      if (changeType === 'moved') {
        title = `${updatedBy.username} moved your card`;
        description = `"${card.title}" was moved`;
      } else if (changeType === 'completed') {
        title = `Card marked complete`;
        description = `"${card.title}" was completed by ${updatedBy.username}`;
      } else {
        title = `${updatedBy.username} updated a card you're watching`;
        description = `"${card.title}" was updated`;
      }

      await this.sendNotification(
        userId,
        'card_update',
        boardId,
        cardId,
        title,
        description,
        {
          actor_id: updatedBy.id,
          actor_username: updatedBy.username,
          change_type: changeType,
          card_title: card.title,
          changes: changes
        }
      );
    } catch (error) {
      log.error('Error notifying card update', { boardId, cardId, error: error.message, stack: error.stack });
    }
  }

  /**
   * Get user's notifications
   * @param {number} userId - User ID
   * @param {number} limit - Max results
   * @param {number} offset - Pagination offset
   * @returns {object} { notifications, total_count }
   */
  async getUserNotifications(userId, limit = 20, offset = 0) {
    try {
      const query = `
        SELECT 
          id, user_id, type, board_id, card_id, 
          title, description, metadata, read, created_at
        FROM dataflow_notifications
        WHERE user_id = $1
        ORDER BY created_at DESC
        LIMIT $2 OFFSET $3;
      `;

      const countQuery = `
        SELECT COUNT(*) as total
        FROM dataflow_notifications
        WHERE user_id = $1;
      `;

      const [notificationsResult, countResult] = await Promise.all([
        pool.query(query, [userId, limit, offset]),
        pool.query(countQuery, [userId])
      ]);

      return {
        notifications: notificationsResult.rows,
        total_count: parseInt(countResult.rows[0].total, 10)
      };
    } catch (error) {
      log.error('Error fetching notifications', { userId, error: error.message, stack: error.stack });
      throw error;
    }
  }

  /**
   * Get unread notification count
   * @param {number} userId - User ID
   * @returns {number} Unread count
   */
  async getUnreadCount(userId) {
    try {
      const query = `
        SELECT COUNT(*) as count
        FROM dataflow_notifications
        WHERE user_id = $1 AND read = false;
      `;

      const result = await pool.query(query, [userId]);
      return parseInt(result.rows[0].count, 10);
    } catch (error) {
      log.error('Error getting unread count', { userId, error: error.message, stack: error.stack });
      return 0;
    }
  }

  /**
   * Mark notification as read
   * @param {number} userId - User ID
   * @param {string} notificationId - Notification ID
   */
  async markAsRead(userId, notificationId) {
    try {
      const query = `
        UPDATE dataflow_notifications
        SET read = true, updated_at = NOW()
        WHERE id = $1 AND user_id = $2
        RETURNING *;
      `;

      const result = await pool.query(query, [notificationId, userId]);
      return result.rows[0];
    } catch (error) {
      log.error('Error marking notification as read', { notificationId, userId, error: error.message, stack: error.stack });
      throw error;
    }
  }

  /**
   * Mark all notifications as read
   * @param {number} userId - User ID
   */
  async markAllAsRead(userId) {
    try {
      const query = `
        UPDATE dataflow_notifications
        SET read = true, updated_at = NOW()
        WHERE user_id = $1 AND read = false
        RETURNING COUNT(*);
      `;

      const result = await pool.query(query, [userId]);
      return result.rows[0];
    } catch (error) {
      log.error('Error marking all notifications as read', { userId, error: error.message, stack: error.stack });
      throw error;
    }
  }

  /**
   * Delete notification
   * @param {number} userId - User ID
   * @param {string} notificationId - Notification ID
   */
  async deleteNotification(userId, notificationId) {
    try {
      const query = `
        DELETE FROM dataflow_notifications
        WHERE id = $1 AND user_id = $2
        RETURNING id;
      `;

      const result = await pool.query(query, [notificationId, userId]);
      return result.rows[0] ? true : false;
    } catch (error) {
      log.error('Error deleting notification', { notificationId, userId, error: error.message, stack: error.stack });
      throw error;
    }
  }

  /**
   * Initialize database table
   */
  async initNotificationTables() {
    try {
      const query = `
        CREATE TABLE IF NOT EXISTS dataflow_notifications (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          type VARCHAR(50) NOT NULL,
          board_id UUID REFERENCES dataflow_boards(id) ON DELETE CASCADE,
          card_id UUID REFERENCES dataflow_cards(id) ON DELETE CASCADE,
          title VARCHAR(255) NOT NULL,
          description TEXT,
          metadata JSONB DEFAULT '{}'::jsonb,
          read BOOLEAN DEFAULT false,
          created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
        );

        CREATE INDEX IF NOT EXISTS idx_user_created ON dataflow_notifications(user_id, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_user_read ON dataflow_notifications(user_id, read);

        -- Create trigger for updated_at
        CREATE OR REPLACE FUNCTION update_dataflow_notifications_updated_at()
        RETURNS TRIGGER AS $$
        BEGIN
          NEW.updated_at = CURRENT_TIMESTAMP;
          RETURN NEW;
        END;
        $$ LANGUAGE plpgsql;

        CREATE OR REPLACE TRIGGER dataflow_notifications_updated_at_trigger
        BEFORE UPDATE ON dataflow_notifications
        FOR EACH ROW
        EXECUTE FUNCTION update_dataflow_notifications_updated_at();

        CREATE INDEX IF NOT EXISTS idx_notifications_board_card 
        ON dataflow_notifications(board_id, card_id);
      `;

      await pool.query(query);
      log.info('DataFlow notifications table initialized');
    } catch (error) {
      if (!error.message.includes('already exists')) {
        log.error('Error initializing notification tables', { error: error.message, stack: error.stack });
      }
    }
  }
}

module.exports = new DataFlowNotificationService();
