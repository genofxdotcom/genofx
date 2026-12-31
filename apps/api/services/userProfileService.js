const { query } = require('../config/database');
const { log } = require('../utils/logger');

class UserProfileService {
  /**
   * Get user profile by username or user_id
   */
  async getProfile(identifier, workspaceId = null) {
    try {
      let result;
      if (identifier.startsWith('user_')) {
        // Query by user_id
        result = await query(
          'SELECT * FROM user_profiles WHERE user_id = $1',
          [identifier]
        );
      } else {
        // Query by username
        result = await query(
          'SELECT * FROM user_profiles WHERE username = $1' +
          (workspaceId ? ' AND workspace_id = $2' : ''),
          workspaceId ? [identifier, workspaceId] : [identifier]
        );
      }

      if (result.rows.length === 0) {
        return null;
      }

      const profile = result.rows[0];

      // Get profile links
      const linksResult = await query(
        'SELECT * FROM user_profile_links WHERE user_id = $1 ORDER BY display_order ASC',
        [profile.user_id]
      );

      profile.links = linksResult.rows;
      return profile;
    } catch (error) {
      log.error('Error getting user profile:', error);
      throw error;
    }
  }

  /**
   * Create or update user profile
   */
  async updateProfile(userId, workspaceId, profileData) {
    try {
      const {
        username,
        display_name,
        bio,
        avatar_url,
        cover_image_url,
        location,
        website,
        is_public
      } = profileData;

      // Check if profile exists
      const existingResult = await query(
        'SELECT id FROM user_profiles WHERE user_id = $1',
        [userId]
      );

      let result;
      if (existingResult.rows.length > 0) {
        // Update existing profile
        result = await query(
          `UPDATE user_profiles 
           SET display_name = COALESCE($1, display_name),
               bio = COALESCE($2, bio),
               avatar_url = COALESCE($3, avatar_url),
               cover_image_url = COALESCE($4, cover_image_url),
               location = COALESCE($5, location),
               website = COALESCE($6, website),
               is_public = COALESCE($7, is_public),
               updated_at = CURRENT_TIMESTAMP
           WHERE user_id = $8
           RETURNING *`,
          [display_name, bio, avatar_url, cover_image_url, location, website, is_public, userId]
        );
      } else {
        // Create new profile
        result = await query(
          `INSERT INTO user_profiles 
           (user_id, workspace_id, username, display_name, bio, avatar_url, cover_image_url, location, website, is_public)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
           RETURNING *`,
          [userId, workspaceId, username || userId, display_name, bio, avatar_url, cover_image_url, location, website, is_public !== false]
        );
      }

      return result.rows[0];
    } catch (error) {
      log.error('Error updating user profile:', error);
      throw error;
    }
  }

  /**
   * Add a link to user profile
   */
  async addLink(userId, linkType, linkUrl, linkLabel = null) {
    try {
      const result = await query(
        `INSERT INTO user_profile_links (user_id, link_type, link_url, link_label, display_order)
         VALUES ($1, $2, $3, $4, (SELECT COALESCE(MAX(display_order), 0) + 1 FROM user_profile_links WHERE user_id = $1))
         RETURNING *`,
        [userId, linkType, linkUrl, linkLabel]
      );

      return result.rows[0];
    } catch (error) {
      log.error('Error adding profile link:', error);
      throw error;
    }
  }

  /**
   * Remove a link from user profile
   */
  async removeLink(userId, linkId) {
    try {
      const result = await query(
        'DELETE FROM user_profile_links WHERE id = $1 AND user_id = $2 RETURNING *',
        [linkId, userId]
      );

      if (result.rows.length === 0) {
        throw new Error('Link not found');
      }

      return result.rows[0];
    } catch (error) {
      log.error('Error removing profile link:', error);
      throw error;
    }
  }

  /**
   * Update link display order
   */
  async updateLinkOrder(userId, linkId, displayOrder) {
    try {
      const result = await query(
        'UPDATE user_profile_links SET display_order = $1 WHERE id = $2 AND user_id = $3 RETURNING *',
        [displayOrder, linkId, userId]
      );

      if (result.rows.length === 0) {
        throw new Error('Link not found');
      }

      return result.rows[0];
    } catch (error) {
      log.error('Error updating link order:', error);
      throw error;
    }
  }

  /**
   * Get public profiles (for discovery)
   */
  async getPublicProfiles(workspaceId, limit = 20, offset = 0) {
    try {
      const result = await query(
        `SELECT * FROM user_profiles 
         WHERE workspace_id = $1 AND is_public = TRUE
         ORDER BY followers_count DESC, created_at DESC
         LIMIT $2 OFFSET $3`,
        [workspaceId, limit, offset]
      );

      return result.rows;
    } catch (error) {
      log.error('Error getting public profiles:', error);
      throw error;
    }
  }

  /**
   * Search profiles by username or display name
   */
  async searchProfiles(workspaceId, searchTerm, limit = 20) {
    try {
      const searchPattern = `%${searchTerm}%`;
      const result = await query(
        `SELECT * FROM user_profiles 
         WHERE workspace_id = $1 AND is_public = TRUE
         AND (username ILIKE $2 OR display_name ILIKE $2)
         ORDER BY followers_count DESC
         LIMIT $3`,
        [workspaceId, searchPattern, limit]
      );

      return result.rows;
    } catch (error) {
      log.error('Error searching profiles:', error);
      throw error;
    }
  }

  /**
   * Update follower/following counts
   */
  async updateFollowCounts(userId, followersCount, followingCount) {
    try {
      const result = await query(
        `UPDATE user_profiles 
         SET followers_count = $1, following_count = $2, updated_at = CURRENT_TIMESTAMP
         WHERE user_id = $3
         RETURNING *`,
        [followersCount, followingCount, userId]
      );

      return result.rows[0];
    } catch (error) {
      log.error('Error updating follow counts:', error);
      throw error;
    }
  }

  /**
   * Update posts count
   */
  async updatePostsCount(userId, increment = 1) {
    try {
      const result = await query(
        `UPDATE user_profiles 
         SET posts_count = posts_count + $1, updated_at = CURRENT_TIMESTAMP
         WHERE user_id = $2
         RETURNING *`,
        [increment, userId]
      );

      return result.rows[0];
    } catch (error) {
      log.error('Error updating posts count:', error);
      throw error;
    }
  }
}

module.exports = new UserProfileService();
