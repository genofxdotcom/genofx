const { query } = require('../config/database');
const { log } = require('../utils/logger');
const { v4: uuidv4 } = require('uuid');

class CommunityNotificationService {
  /**
   * Create a notification
   */
  async createNotification(userId, workspaceId, type, actorId, data = {}) {
    try {
      const notificationId = `notif_${uuidv4()}`;
      const { post_id, reply_id, quote_id, title, message } = data;

      const result = await query(
        `INSERT INTO notifications 
         (notification_id, user_id, workspace_id, type, actor_id, post_id, reply_id, quote_id, title, message, data)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         RETURNING *`,
        [
          notificationId,
          userId,
          workspaceId,
          type,
          actorId,
          post_id || null,
          reply_id || null,
          quote_id || null,
          title || null,
          message || null,
          JSON.stringify(data)
        ]
      );

      return result.rows[0];
    } catch (error) {
      log.error('Error creating notification:', error);
      throw error;
    }
  }

  /**
   * Get notifications for a user
   */
  async getNotifications(userId, workspaceId, limit = 20, offset = 0, unreadOnly = false) {
    try {
      let sql = `SELECT n.*, up.username, up.display_name, up.avatar_url
                 FROM notifications n
                 LEFT JOIN user_profiles up ON n.actor_id = up.user_id
                 WHERE n.user_id = $1 AND n.workspace_id = $2`;
      const params = [userId, workspaceId];

      if (unreadOnly) {
        sql += ' AND n.is_read = FALSE';
      }

      sql += ' ORDER BY n.created_at DESC LIMIT $3 OFFSET $4';
      params.push(limit, offset);

      const result = await query(sql, params);
      return result.rows;
    } catch (error) {
      log.error('Error getting notifications:', error);
      throw error;
    }
  }

  /**
   * Mark notification as read
   */
  async markAsRead(notificationId, userId) {
    try {
      const result = await query(
        'UPDATE notifications SET is_read = TRUE WHERE notification_id = $1 AND user_id = $2 RETURNING *',
        [notificationId, userId]
      );

      if (result.rows.length === 0) {
        throw new Error('Notification not found');
      }

      return result.rows[0];
    } catch (error) {
      log.error('Error marking notification as read:', error);
      throw error;
    }
  }

  /**
   * Mark all notifications as read
   */
  async markAllAsRead(userId, workspaceId) {
    try {
      const result = await query(
        'UPDATE notifications SET is_read = TRUE WHERE user_id = $1 AND workspace_id = $2 AND is_read = FALSE RETURNING *',
        [userId, workspaceId]
      );

      return result.rows;
    } catch (error) {
      log.error('Error marking all notifications as read:', error);
      throw error;
    }
  }

  /**
   * Delete a notification
   */
  async deleteNotification(notificationId, userId) {
    try {
      const result = await query(
        'DELETE FROM notifications WHERE notification_id = $1 AND user_id = $2 RETURNING *',
        [notificationId, userId]
      );

      if (result.rows.length === 0) {
        throw new Error('Notification not found');
      }

      return result.rows[0];
    } catch (error) {
      log.error('Error deleting notification:', error);
      throw error;
    }
  }

  /**
   * Get unread count
   */
  async getUnreadCount(userId, workspaceId) {
    try {
      const result = await query(
        'SELECT COUNT(*) as count FROM notifications WHERE user_id = $1 AND workspace_id = $2 AND is_read = FALSE',
        [userId, workspaceId]
      );

      return parseInt(result.rows[0].count);
    } catch (error) {
      log.error('Error getting unread count:', error);
      throw error;
    }
  }

  /**
   * Notify followers when user creates a post
   */
  async notifyFollowersOnPost(userId, workspaceId, postId, postTitle) {
    try {
      // Get all followers
      const followersResult = await query(
        'SELECT follower_id FROM followers WHERE following_id = $1 AND workspace_id = $2',
        [userId, workspaceId]
      );

      const notifications = [];
      for (const row of followersResult.rows) {
        const notif = await this.createNotification(
          row.follower_id,
          workspaceId,
          'post',
          userId,
          {
            post_id: postId,
            title: 'New post from someone you follow',
            message: postTitle
          }
        );
        notifications.push(notif);
      }

      return notifications;
    } catch (error) {
      log.error('Error notifying followers on post:', error);
      throw error;
    }
  }

  /**
   * Notify user when someone follows them
   */
  async notifyOnFollow(userId, followerId, workspaceId) {
    try {
      return await this.createNotification(
        userId,
        workspaceId,
        'follow',
        followerId,
        {
          title: 'New follower',
          message: 'Someone started following you'
        }
      );
    } catch (error) {
      log.error('Error notifying on follow:', error);
      throw error;
    }
  }

  /**
   * Notify user when someone likes their post
   */
  async notifyOnLike(userId, likerId, workspaceId, postId) {
    try {
      return await this.createNotification(
        userId,
        workspaceId,
        'like',
        likerId,
        {
          post_id: postId,
          title: 'Someone liked your post',
          message: 'Your post received a like'
        }
      );
    } catch (error) {
      log.error('Error notifying on like:', error);
      throw error;
    }
  }

  /**
   * Notify user when someone replies to their post
   */
  async notifyOnReply(userId, replierId, workspaceId, postId, replyId, replyContent) {
    try {
      return await this.createNotification(
        userId,
        workspaceId,
        'reply',
        replierId,
        {
          post_id: postId,
          reply_id: replyId,
          title: 'New reply to your post',
          message: replyContent.substring(0, 100)
        }
      );
    } catch (error) {
      log.error('Error notifying on reply:', error);
      throw error;
    }
  }

  /**
   * Notify user when someone reposts their post
   */
  async notifyOnRepost(userId, reposterId, workspaceId, postId) {
    try {
      return await this.createNotification(
        userId,
        workspaceId,
        'repost',
        reposterId,
        {
          post_id: postId,
          title: 'Someone reposted your post',
          message: 'Your post was reposted'
        }
      );
    } catch (error) {
      log.error('Error notifying on repost:', error);
      throw error;
    }
  }

  /**
   * Notify user when someone quotes their post
   */
  async notifyOnQuote(userId, quoterId, workspaceId, postId, quoteId, quoteContent) {
    try {
      return await this.createNotification(
        userId,
        workspaceId,
        'quote',
        quoterId,
        {
          post_id: postId,
          quote_id: quoteId,
          title: 'Someone quoted your post',
          message: quoteContent.substring(0, 100)
        }
      );
    } catch (error) {
      log.error('Error notifying on quote:', error);
      throw error;
    }
  }

  /**
   * Notify user when someone mentions them
   */
  async notifyOnMention(userId, mentionerId, workspaceId, postId, postContent) {
    try {
      return await this.createNotification(
        userId,
        workspaceId,
        'mention',
        mentionerId,
        {
          post_id: postId,
          title: 'You were mentioned',
          message: postContent.substring(0, 100)
        }
      );
    } catch (error) {
      log.error('Error notifying on mention:', error);
      throw error;
    }
  }
}

module.exports = new CommunityNotificationService();
