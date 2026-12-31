const { query } = require('../config/database');
const { log } = require('../utils/logger');
const userProfileService = require('./userProfileService');

class FollowersService {
  /**
   * Follow a user
   */
  async followUser(followerId, followingId, workspaceId) {
    try {
      if (followerId === followingId) {
        throw new Error('Cannot follow yourself');
      }

      // Check if already following
      const existingResult = await query(
        'SELECT id FROM followers WHERE follower_id = $1 AND following_id = $2 AND workspace_id = $3',
        [followerId, followingId, workspaceId]
      );

      if (existingResult.rows.length > 0) {
        throw new Error('Already following this user');
      }

      // Add follow relationship
      const result = await query(
        `INSERT INTO followers (follower_id, following_id, workspace_id)
         VALUES ($1, $2, $3)
         RETURNING *`,
        [followerId, followingId, workspaceId]
      );

      // Update follower and following counts
      await this.updateFollowCounts(followingId, workspaceId);
      await this.updateFollowingCounts(followerId, workspaceId);

      return result.rows[0];
    } catch (error) {
      log.error('Error following user:', error);
      throw error;
    }
  }

  /**
   * Unfollow a user
   */
  async unfollowUser(followerId, followingId, workspaceId) {
    try {
      const result = await query(
        'DELETE FROM followers WHERE follower_id = $1 AND following_id = $2 AND workspace_id = $3 RETURNING *',
        [followerId, followingId, workspaceId]
      );

      if (result.rows.length === 0) {
        throw new Error('Not following this user');
      }

      // Update follower and following counts
      await this.updateFollowCounts(followingId, workspaceId);
      await this.updateFollowingCounts(followerId, workspaceId);

      return result.rows[0];
    } catch (error) {
      log.error('Error unfollowing user:', error);
      throw error;
    }
  }

  /**
   * Get followers list
   */
  async getFollowers(userId, workspaceId, limit = 20, offset = 0) {
    try {
      const result = await query(
        `SELECT f.*, up.username, up.display_name, up.avatar_url
         FROM followers f
         JOIN user_profiles up ON f.follower_id = up.user_id
         WHERE f.following_id = $1 AND f.workspace_id = $2
         ORDER BY f.created_at DESC
         LIMIT $3 OFFSET $4`,
        [userId, workspaceId, limit, offset]
      );

      return result.rows;
    } catch (error) {
      log.error('Error getting followers:', error);
      throw error;
    }
  }

  /**
   * Get following list
   */
  async getFollowing(userId, workspaceId, limit = 20, offset = 0) {
    try {
      const result = await query(
        `SELECT f.*, up.username, up.display_name, up.avatar_url
         FROM followers f
         JOIN user_profiles up ON f.following_id = up.user_id
         WHERE f.follower_id = $1 AND f.workspace_id = $2
         ORDER BY f.created_at DESC
         LIMIT $3 OFFSET $4`,
        [userId, workspaceId, limit, offset]
      );

      return result.rows;
    } catch (error) {
      log.error('Error getting following:', error);
      throw error;
    }
  }

  /**
   * Check if user is following another user
   */
  async isFollowing(followerId, followingId, workspaceId) {
    try {
      const result = await query(
        'SELECT id FROM followers WHERE follower_id = $1 AND following_id = $2 AND workspace_id = $3',
        [followerId, followingId, workspaceId]
      );

      return result.rows.length > 0;
    } catch (error) {
      log.error('Error checking follow status:', error);
      throw error;
    }
  }

  /**
   * Get followers count
   */
  async getFollowersCount(userId, workspaceId) {
    try {
      const result = await query(
        'SELECT COUNT(*) as count FROM followers WHERE following_id = $1 AND workspace_id = $2',
        [userId, workspaceId]
      );

      return parseInt(result.rows[0].count);
    } catch (error) {
      log.error('Error getting followers count:', error);
      throw error;
    }
  }

  /**
   * Get following count
   */
  async getFollowingCount(userId, workspaceId) {
    try {
      const result = await query(
        'SELECT COUNT(*) as count FROM followers WHERE follower_id = $1 AND workspace_id = $2',
        [userId, workspaceId]
      );

      return parseInt(result.rows[0].count);
    } catch (error) {
      log.error('Error getting following count:', error);
      throw error;
    }
  }

  /**
   * Update follower count in user_profiles
   */
  async updateFollowCounts(userId, workspaceId) {
    try {
      const followersCount = await this.getFollowersCount(userId, workspaceId);
      const followingCount = await this.getFollowingCount(userId, workspaceId);

      await userProfileService.updateFollowCounts(userId, followersCount, followingCount);
    } catch (error) {
      log.error('Error updating follow counts:', error);
      throw error;
    }
  }

  /**
   * Update following count in user_profiles
   */
  async updateFollowingCounts(userId, workspaceId) {
    try {
      const followingCount = await this.getFollowingCount(userId, workspaceId);
      const followersCount = await this.getFollowersCount(userId, workspaceId);

      await userProfileService.updateFollowCounts(userId, followersCount, followingCount);
    } catch (error) {
      log.error('Error updating following counts:', error);
      throw error;
    }
  }

  /**
   * Get mutual followers
   */
  async getMutualFollowers(userId1, userId2, workspaceId) {
    try {
      const result = await query(
        `SELECT f1.follower_id
         FROM followers f1
         WHERE f1.following_id = $1 AND f1.workspace_id = $3
         AND EXISTS (
           SELECT 1 FROM followers f2
           WHERE f2.following_id = $2 AND f2.follower_id = f1.follower_id AND f2.workspace_id = $3
         )`,
        [userId1, userId2, workspaceId]
      );

      return result.rows.map(row => row.follower_id);
    } catch (error) {
      log.error('Error getting mutual followers:', error);
      throw error;
    }
  }
}

module.exports = new FollowersService();
