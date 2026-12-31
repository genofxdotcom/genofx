/**
 * Social Media Service
 * Handles all database operations for social media connections, posts, analytics, and settings
 */

const db = require('../config/db');
const { log } = require('../utils/logger');

class SocialMediaService {
  /**
   * Add a new social media connection
   * @param {string} userId - User ID
   * @param {string} platform - Social platform (instagram, facebook, linkedin, tiktok, pinterest, threads)
   * @param {object} credentials - Connection credentials
   * @returns {Promise<object>} Created connection
   */
  async addConnection(userId, platform, credentials) {
    try {
      if (!userId || !platform || !credentials) {
        throw new Error('Missing required parameters: userId, platform, credentials');
      }

      const validPlatforms = ['instagram', 'facebook', 'linkedin', 'tiktok', 'pinterest', 'threads'];
      if (!validPlatforms.includes(platform)) {
        throw new Error(`Invalid platform: ${platform}`);
      }

      const result = await db.query(
        `INSERT INTO social_connections 
         (user_id, platform, account_id, account_name, access_token, refresh_token, token_expires_at, is_active)
         VALUES ($1, $2, $3, $4, $5, $6, $7, true)
         RETURNING *`,
        [
          userId,
          platform,
          credentials.accountId,
          credentials.accountName || null,
          credentials.accessToken,
          credentials.refreshToken || null,
          credentials.tokenExpiresAt || null
        ]
      );

      log.info('[SocialMediaService] Connection added', { userId, platform, connectionId: result.rows[0].id });
      return result.rows[0];
    } catch (error) {
      log.error('[SocialMediaService] Error adding connection:', { error: error.message, userId, platform });
      throw error;
    }
  }

  /**
   * Get connections for a user
   * @param {string} userId - User ID
   * @param {string} platform - Optional platform filter
   * @returns {Promise<array>} List of connections
   */
  async getConnections(userId, platform = null) {
    try {
      if (!userId) {
        throw new Error('Missing required parameter: userId');
      }

      let query = 'SELECT * FROM social_connections WHERE user_id = $1';
      const params = [userId];

      if (platform) {
        query += ' AND platform = $2';
        params.push(platform);
      }

      query += ' ORDER BY created_at DESC';

      const result = await db.query(query, params);
      return result.rows;
    } catch (error) {
      log.error('[SocialMediaService] Error getting connections:', { error: error.message, userId, platform });
      throw error;
    }
  }

  /**
   * Get a specific connection
   * @param {string} connectionId - Connection ID
   * @returns {Promise<object>} Connection details
   */
  async getConnection(connectionId) {
    try {
      if (!connectionId) {
        throw new Error('Missing required parameter: connectionId');
      }

      const result = await db.query(
        'SELECT * FROM social_connections WHERE id = $1',
        [connectionId]
      );

      if (result.rows.length === 0) {
        throw new Error(`Connection not found: ${connectionId}`);
      }

      return result.rows[0];
    } catch (error) {
      log.error('[SocialMediaService] Error getting connection:', { error: error.message, connectionId });
      throw error;
    }
  }

  /**
   * Remove a social media connection
   * @param {string} userId - User ID
   * @param {string} connectionId - Connection ID
   * @returns {Promise<void>}
   */
  async removeConnection(userId, connectionId) {
    try {
      if (!userId || !connectionId) {
        throw new Error('Missing required parameters: userId, connectionId');
      }

      const result = await db.query(
        'DELETE FROM social_connections WHERE id = $1 AND user_id = $2 RETURNING id',
        [connectionId, userId]
      );

      if (result.rows.length === 0) {
        throw new Error('Connection not found or unauthorized');
      }

      log.info('[SocialMediaService] Connection removed', { userId, connectionId });
    } catch (error) {
      log.error('[SocialMediaService] Error removing connection:', { error: error.message, userId, connectionId });
      throw error;
    }
  }

  /**
   * Schedule a new post
   * @param {string} userId - User ID
   * @param {string} connectionId - Connection ID
   * @param {object} postData - Post data
   * @returns {Promise<object>} Created post
   */
  async schedulePost(userId, connectionId, postData) {
    try {
      if (!userId || !connectionId || !postData) {
        throw new Error('Missing required parameters: userId, connectionId, postData');
      }

      // Verify connection belongs to user
      const connection = await this.getConnection(connectionId);
      if (connection.user_id !== userId) {
        throw new Error('Unauthorized: Connection does not belong to user');
      }

      const result = await db.query(
        `INSERT INTO scheduled_posts 
         (connection_id, title, content, media_urls, scheduled_time, status)
         VALUES ($1, $2, $3, $4, $5, 'scheduled')
         RETURNING *`,
        [
          connectionId,
          postData.title || null,
          postData.content,
          postData.mediaUrls || [],
          postData.scheduledTime
        ]
      );

      log.info('[SocialMediaService] Post scheduled', { userId, connectionId, postId: result.rows[0].id });
      return result.rows[0];
    } catch (error) {
      log.error('[SocialMediaService] Error scheduling post:', { error: error.message, userId, connectionId });
      throw error;
    }
  }

  /**
   * Get scheduled posts for a user
   * @param {string} userId - User ID
   * @param {string} status - Optional status filter
   * @returns {Promise<array>} List of posts
   */
  async getScheduledPosts(userId, status = null) {
    try {
      if (!userId) {
        throw new Error('Missing required parameter: userId');
      }

      let query = `
        SELECT sp.* FROM scheduled_posts sp
        JOIN social_connections sc ON sp.connection_id = sc.id
        WHERE sc.user_id = $1
      `;
      const params = [userId];

      if (status) {
        query += ' AND sp.status = $2';
        params.push(status);
      }

      query += ' ORDER BY sp.scheduled_time DESC';

      const result = await db.query(query, params);
      return result.rows;
    } catch (error) {
      log.error('[SocialMediaService] Error getting scheduled posts:', { error: error.message, userId, status });
      throw error;
    }
  }

  /**
   * Get a specific post
   * @param {string} postId - Post ID
   * @returns {Promise<object>} Post details
   */
  async getPost(postId) {
    try {
      if (!postId) {
        throw new Error('Missing required parameter: postId');
      }

      const result = await db.query(
        'SELECT * FROM scheduled_posts WHERE id = $1',
        [postId]
      );

      if (result.rows.length === 0) {
        throw new Error(`Post not found: ${postId}`);
      }

      return result.rows[0];
    } catch (error) {
      log.error('[SocialMediaService] Error getting post:', { error: error.message, postId });
      throw error;
    }
  }

  /**
   * Update a scheduled post
   * @param {string} userId - User ID
   * @param {string} postId - Post ID
   * @param {object} updates - Updates to apply
   * @returns {Promise<object>} Updated post
   */
  async updatePost(userId, postId, updates) {
    try {
      if (!userId || !postId || !updates) {
        throw new Error('Missing required parameters: userId, postId, updates');
      }

      // Verify post belongs to user
      const post = await this.getPost(postId);
      const connection = await this.getConnection(post.connection_id);
      if (connection.user_id !== userId) {
        throw new Error('Unauthorized: Post does not belong to user');
      }

      const allowedFields = ['title', 'content', 'media_urls', 'scheduled_time'];
      const updateFields = [];
      const updateValues = [];
      let paramIndex = 1;

      for (const [key, value] of Object.entries(updates)) {
        if (allowedFields.includes(key)) {
          updateFields.push(`${key} = $${paramIndex}`);
          updateValues.push(value);
          paramIndex++;
        }
      }

      if (updateFields.length === 0) {
        throw new Error('No valid fields to update');
      }

      updateFields.push(`updated_at = NOW()`);
      updateValues.push(postId);

      const query = `
        UPDATE scheduled_posts 
        SET ${updateFields.join(', ')}
        WHERE id = $${paramIndex}
        RETURNING *
      `;

      const result = await db.query(query, updateValues);
      log.info('[SocialMediaService] Post updated', { userId, postId });
      return result.rows[0];
    } catch (error) {
      log.error('[SocialMediaService] Error updating post:', { error: error.message, userId, postId });
      throw error;
    }
  }

  /**
   * Cancel a scheduled post
   * @param {string} userId - User ID
   * @param {string} postId - Post ID
   * @returns {Promise<object>} Updated post
   */
  async cancelPost(userId, postId) {
    try {
      if (!userId || !postId) {
        throw new Error('Missing required parameters: userId, postId');
      }

      // Verify post belongs to user
      const post = await this.getPost(postId);
      const connection = await this.getConnection(post.connection_id);
      if (connection.user_id !== userId) {
        throw new Error('Unauthorized: Post does not belong to user');
      }

      const result = await db.query(
        `UPDATE scheduled_posts 
         SET status = 'cancelled', updated_at = NOW()
         WHERE id = $1
         RETURNING *`,
        [postId]
      );

      log.info('[SocialMediaService] Post cancelled', { userId, postId });
      return result.rows[0];
    } catch (error) {
      log.error('[SocialMediaService] Error cancelling post:', { error: error.message, userId, postId });
      throw error;
    }
  }

  /**
   * Get analytics for a connection
   * @param {string} userId - User ID
   * @param {string} connectionId - Connection ID
   * @param {object} dateRange - Date range {startDate, endDate}
   * @returns {Promise<array>} Analytics data
   */
  async getAnalytics(userId, connectionId, dateRange = {}) {
    try {
      if (!userId || !connectionId) {
        throw new Error('Missing required parameters: userId, connectionId');
      }

      // Verify connection belongs to user
      const connection = await this.getConnection(connectionId);
      if (connection.user_id !== userId) {
        throw new Error('Unauthorized: Connection does not belong to user');
      }

      let query = 'SELECT * FROM analytics_data WHERE connection_id = $1';
      const params = [connectionId];

      if (dateRange.startDate && dateRange.endDate) {
        query += ' AND metric_date BETWEEN $2 AND $3';
        params.push(dateRange.startDate, dateRange.endDate);
      }

      query += ' ORDER BY metric_date DESC, metric_type ASC';

      const result = await db.query(query, params);
      return result.rows;
    } catch (error) {
      log.error('[SocialMediaService] Error getting analytics:', { error: error.message, userId, connectionId });
      throw error;
    }
  }

  /**
   * Get analytics summary for a user
   * @param {string} userId - User ID
   * @param {object} dateRange - Date range {startDate, endDate}
   * @returns {Promise<object>} Analytics summary
   */
  async getAnalyticsSummary(userId, dateRange = {}) {
    try {
      if (!userId) {
        throw new Error('Missing required parameter: userId');
      }

      let query = `
        SELECT 
          metric_type,
          SUM(metric_value) as total_value,
          AVG(metric_value) as avg_value,
          MAX(metric_value) as max_value,
          COUNT(*) as count
        FROM analytics_data ad
        JOIN social_connections sc ON ad.connection_id = sc.id
        WHERE sc.user_id = $1
      `;
      const params = [userId];

      if (dateRange.startDate && dateRange.endDate) {
        query += ' AND ad.metric_date BETWEEN $2 AND $3';
        params.push(dateRange.startDate, dateRange.endDate);
      }

      query += ' GROUP BY metric_type ORDER BY total_value DESC';

      const result = await db.query(query, params);
      return result.rows;
    } catch (error) {
      log.error('[SocialMediaService] Error getting analytics summary:', { error: error.message, userId });
      throw error;
    }
  }

  /**
   * Get user settings
   * @param {string} userId - User ID
   * @returns {Promise<object>} User settings
   */
  async getSettings(userId) {
    try {
      if (!userId) {
        throw new Error('Missing required parameter: userId');
      }

      const result = await db.query(
        'SELECT * FROM app_settings WHERE user_id = $1',
        [userId]
      );

      if (result.rows.length === 0) {
        // Create default settings if they don't exist
        return await this.createDefaultSettings(userId);
      }

      return result.rows[0];
    } catch (error) {
      log.error('[SocialMediaService] Error getting settings:', { error: error.message, userId });
      throw error;
    }
  }

  /**
   * Create default settings for a user
   * @param {string} userId - User ID
   * @returns {Promise<object>} Created settings
   */
  async createDefaultSettings(userId) {
    try {
      const result = await db.query(
        `INSERT INTO app_settings 
         (user_id, auto_publish_enabled, default_timezone, analytics_sync_frequency, max_scheduled_posts)
         VALUES ($1, false, 'UTC', 'daily', 100)
         ON CONFLICT (user_id) DO UPDATE SET updated_at = NOW()
         RETURNING *`,
        [userId]
      );

      return result.rows[0];
    } catch (error) {
      log.error('[SocialMediaService] Error creating default settings:', { error: error.message, userId });
      throw error;
    }
  }

  /**
   * Update user settings
   * @param {string} userId - User ID
   * @param {object} settings - Settings to update
   * @returns {Promise<object>} Updated settings
   */
  async updateSettings(userId, settings) {
    try {
      if (!userId || !settings) {
        throw new Error('Missing required parameters: userId, settings');
      }

      const allowedFields = ['auto_publish_enabled', 'default_timezone', 'analytics_sync_frequency', 'max_scheduled_posts'];
      const updateFields = [];
      const updateValues = [];
      let paramIndex = 1;

      for (const [key, value] of Object.entries(settings)) {
        if (allowedFields.includes(key)) {
          updateFields.push(`${key} = $${paramIndex}`);
          updateValues.push(value);
          paramIndex++;
        }
      }

      if (updateFields.length === 0) {
        throw new Error('No valid fields to update');
      }

      updateFields.push(`updated_at = NOW()`);
      updateValues.push(userId);

      const query = `
        UPDATE app_settings 
        SET ${updateFields.join(', ')}
        WHERE user_id = $${paramIndex}
        RETURNING *
      `;

      const result = await db.query(query, updateValues);

      if (result.rows.length === 0) {
        // Create default settings if they don't exist
        return await this.createDefaultSettings(userId);
      }

      log.info('[SocialMediaService] Settings updated', { userId });
      return result.rows[0];
    } catch (error) {
      log.error('[SocialMediaService] Error updating settings:', { error: error.message, userId });
      throw error;
    }
  }

  /**
   * Get notification preferences for a user
   * @param {string} userId - User ID
   * @returns {Promise<object>} Notification preferences
   */
  async getNotificationPreferences(userId) {
    try {
      if (!userId) {
        throw new Error('Missing required parameter: userId');
      }

      const result = await db.query(
        'SELECT * FROM social_notification_preferences WHERE user_id = $1',
        [userId]
      );

      if (result.rows.length === 0) {
        // Create default preferences if they don't exist
        return await this.createDefaultNotificationPreferences(userId);
      }

      return result.rows[0];
    } catch (error) {
      log.error('[SocialMediaService] Error getting notification preferences:', { error: error.message, userId });
      throw error;
    }
  }

  /**
   * Create default notification preferences for a user
   * @param {string} userId - User ID
   * @returns {Promise<object>} Created preferences
   */
  async createDefaultNotificationPreferences(userId) {
    try {
      const result = await db.query(
        `INSERT INTO social_notification_preferences 
         (user_id, email_on_post_published, email_on_post_failed, email_on_analytics_ready,
          push_on_post_published, push_on_post_failed, push_on_analytics_ready, digest_frequency)
         VALUES ($1, true, true, false, true, true, false, 'daily')
         ON CONFLICT (user_id) DO UPDATE SET updated_at = NOW()
         RETURNING *`,
        [userId]
      );

      return result.rows[0];
    } catch (error) {
      log.error('[SocialMediaService] Error creating default notification preferences:', { error: error.message, userId });
      throw error;
    }
  }

  /**
   * Update notification preferences
   * @param {string} userId - User ID
   * @param {object} preferences - Preferences to update
   * @returns {Promise<object>} Updated preferences
   */
  async updateNotificationPreferences(userId, preferences) {
    try {
      if (!userId || !preferences) {
        throw new Error('Missing required parameters: userId, preferences');
      }

      const allowedFields = [
        'email_on_post_published', 'email_on_post_failed', 'email_on_analytics_ready',
        'push_on_post_published', 'push_on_post_failed', 'push_on_analytics_ready', 'digest_frequency'
      ];
      const updateFields = [];
      const updateValues = [];
      let paramIndex = 1;

      for (const [key, value] of Object.entries(preferences)) {
        if (allowedFields.includes(key)) {
          updateFields.push(`${key} = $${paramIndex}`);
          updateValues.push(value);
          paramIndex++;
        }
      }

      if (updateFields.length === 0) {
        throw new Error('No valid fields to update');
      }

      updateFields.push(`updated_at = NOW()`);
      updateValues.push(userId);

      const query = `
        UPDATE social_notification_preferences 
        SET ${updateFields.join(', ')}
        WHERE user_id = $${paramIndex}
        RETURNING *
      `;

      const result = await db.query(query, updateValues);

      if (result.rows.length === 0) {
        // Create default preferences if they don't exist
        return await this.createDefaultNotificationPreferences(userId);
      }

      log.info('[SocialMediaService] Notification preferences updated', { userId });
      return result.rows[0];
    } catch (error) {
      log.error('[SocialMediaService] Error updating notification preferences:', { error: error.message, userId });
      throw error;
    }
  }
}

module.exports = new SocialMediaService();
