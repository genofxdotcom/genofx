const { query } = require('../config/database');
const { log } = require('../utils/logger');

class PostActionsService {
  // ===== LIKES =====

  async likePost(postId, userId, workspaceId) {
    try {
      const result = await query(
        `INSERT INTO post_likes (post_id, user_id, workspace_id)
         VALUES ($1, $2, $3)
         RETURNING *`,
        [postId, userId, workspaceId]
      );
      return result.rows[0];
    } catch (error) {
      log.error('Error liking post:', error);
      throw error;
    }
  }

  async unlikePost(postId, userId, workspaceId) {
    try {
      const result = await query(
        'DELETE FROM post_likes WHERE post_id = $1 AND user_id = $2 AND workspace_id = $3 RETURNING *',
        [postId, userId, workspaceId]
      );
      if (result.rows.length === 0) {
        throw new Error('Like not found');
      }
      return result.rows[0];
    } catch (error) {
      log.error('Error unliking post:', error);
      throw error;
    }
  }

  async getLikes(postId, workspaceId, limit = 20, offset = 0) {
    try {
      const result = await query(
        `SELECT pl.*, up.username, up.display_name, up.avatar_url
         FROM post_likes pl
         JOIN user_profiles up ON pl.user_id = up.user_id
         WHERE pl.post_id = $1 AND pl.workspace_id = $2
         ORDER BY pl.created_at DESC
         LIMIT $3 OFFSET $4`,
        [postId, workspaceId, limit, offset]
      );
      return result.rows;
    } catch (error) {
      log.error('Error getting likes:', error);
      throw error;
    }
  }

  async getLikesCount(postId, workspaceId) {
    try {
      const result = await query(
        'SELECT COUNT(*) as count FROM post_likes WHERE post_id = $1 AND workspace_id = $2',
        [postId, workspaceId]
      );
      return parseInt(result.rows[0].count);
    } catch (error) {
      log.error('Error getting likes count:', error);
      throw error;
    }
  }

  async isLiked(postId, userId, workspaceId) {
    try {
      const result = await query(
        'SELECT id FROM post_likes WHERE post_id = $1 AND user_id = $2 AND workspace_id = $3',
        [postId, userId, workspaceId]
      );
      return result.rows.length > 0;
    } catch (error) {
      log.error('Error checking like status:', error);
      throw error;
    }
  }

  // ===== REPLIES =====

  async createReply(replyId, postId, userId, workspaceId, content) {
    try {
      const result = await query(
        `INSERT INTO post_replies (reply_id, post_id, user_id, workspace_id, content)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING *`,
        [replyId, postId, userId, workspaceId, content]
      );
      return result.rows[0];
    } catch (error) {
      log.error('Error creating reply:', error);
      throw error;
    }
  }

  async deleteReply(replyId, userId) {
    try {
      const result = await query(
        'DELETE FROM post_replies WHERE reply_id = $1 AND user_id = $2 RETURNING *',
        [replyId, userId]
      );
      if (result.rows.length === 0) {
        throw new Error('Reply not found');
      }
      return result.rows[0];
    } catch (error) {
      log.error('Error deleting reply:', error);
      throw error;
    }
  }

  async getReplies(postId, workspaceId, limit = 20, offset = 0) {
    try {
      const result = await query(
        `SELECT pr.*, up.username, up.display_name, up.avatar_url
         FROM post_replies pr
         JOIN user_profiles up ON pr.user_id = up.user_id
         WHERE pr.post_id = $1 AND pr.workspace_id = $2
         ORDER BY pr.created_at DESC
         LIMIT $3 OFFSET $4`,
        [postId, workspaceId, limit, offset]
      );
      return result.rows;
    } catch (error) {
      log.error('Error getting replies:', error);
      throw error;
    }
  }

  async getRepliesCount(postId, workspaceId) {
    try {
      const result = await query(
        'SELECT COUNT(*) as count FROM post_replies WHERE post_id = $1 AND workspace_id = $2',
        [postId, workspaceId]
      );
      return parseInt(result.rows[0].count);
    } catch (error) {
      log.error('Error getting replies count:', error);
      throw error;
    }
  }

  // ===== REPOSTS =====

  async repostPost(postId, userId, workspaceId) {
    try {
      const result = await query(
        `INSERT INTO post_reposts (post_id, user_id, workspace_id)
         VALUES ($1, $2, $3)
         RETURNING *`,
        [postId, userId, workspaceId]
      );
      return result.rows[0];
    } catch (error) {
      log.error('Error reposting:', error);
      throw error;
    }
  }

  async unrepostPost(postId, userId, workspaceId) {
    try {
      const result = await query(
        'DELETE FROM post_reposts WHERE post_id = $1 AND user_id = $2 AND workspace_id = $3 RETURNING *',
        [postId, userId, workspaceId]
      );
      if (result.rows.length === 0) {
        throw new Error('Repost not found');
      }
      return result.rows[0];
    } catch (error) {
      log.error('Error unreposting:', error);
      throw error;
    }
  }

  async getReposts(postId, workspaceId, limit = 20, offset = 0) {
    try {
      const result = await query(
        `SELECT pr.*, up.username, up.display_name, up.avatar_url
         FROM post_reposts pr
         JOIN user_profiles up ON pr.user_id = up.user_id
         WHERE pr.post_id = $1 AND pr.workspace_id = $2
         ORDER BY pr.created_at DESC
         LIMIT $3 OFFSET $4`,
        [postId, workspaceId, limit, offset]
      );
      return result.rows;
    } catch (error) {
      log.error('Error getting reposts:', error);
      throw error;
    }
  }

  async getRepostsCount(postId, workspaceId) {
    try {
      const result = await query(
        'SELECT COUNT(*) as count FROM post_reposts WHERE post_id = $1 AND workspace_id = $2',
        [postId, workspaceId]
      );
      return parseInt(result.rows[0].count);
    } catch (error) {
      log.error('Error getting reposts count:', error);
      throw error;
    }
  }

  async isReposted(postId, userId, workspaceId) {
    try {
      const result = await query(
        'SELECT id FROM post_reposts WHERE post_id = $1 AND user_id = $2 AND workspace_id = $3',
        [postId, userId, workspaceId]
      );
      return result.rows.length > 0;
    } catch (error) {
      log.error('Error checking repost status:', error);
      throw error;
    }
  }

  // ===== QUOTES =====

  async createQuote(quoteId, originalPostId, userId, workspaceId, content) {
    try {
      const result = await query(
        `INSERT INTO post_quotes (quote_id, original_post_id, user_id, workspace_id, content)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING *`,
        [quoteId, originalPostId, userId, workspaceId, content]
      );
      return result.rows[0];
    } catch (error) {
      log.error('Error creating quote:', error);
      throw error;
    }
  }

  async deleteQuote(quoteId, userId) {
    try {
      const result = await query(
        'DELETE FROM post_quotes WHERE quote_id = $1 AND user_id = $2 RETURNING *',
        [quoteId, userId]
      );
      if (result.rows.length === 0) {
        throw new Error('Quote not found');
      }
      return result.rows[0];
    } catch (error) {
      log.error('Error deleting quote:', error);
      throw error;
    }
  }

  async getQuotes(originalPostId, workspaceId, limit = 20, offset = 0) {
    try {
      const result = await query(
        `SELECT pq.*, up.username, up.display_name, up.avatar_url
         FROM post_quotes pq
         JOIN user_profiles up ON pq.user_id = up.user_id
         WHERE pq.original_post_id = $1 AND pq.workspace_id = $2
         ORDER BY pq.created_at DESC
         LIMIT $3 OFFSET $4`,
        [originalPostId, workspaceId, limit, offset]
      );
      return result.rows;
    } catch (error) {
      log.error('Error getting quotes:', error);
      throw error;
    }
  }

  async getQuotesCount(originalPostId, workspaceId) {
    try {
      const result = await query(
        'SELECT COUNT(*) as count FROM post_quotes WHERE original_post_id = $1 AND workspace_id = $2',
        [originalPostId, workspaceId]
      );
      return parseInt(result.rows[0].count);
    } catch (error) {
      log.error('Error getting quotes count:', error);
      throw error;
    }
  }

  // ===== BOOKMARKS =====

  async bookmarkPost(postId, userId, workspaceId) {
    try {
      const result = await query(
        `INSERT INTO post_bookmarks (post_id, user_id, workspace_id)
         VALUES ($1, $2, $3)
         RETURNING *`,
        [postId, userId, workspaceId]
      );
      return result.rows[0];
    } catch (error) {
      log.error('Error bookmarking post:', error);
      throw error;
    }
  }

  async unbookmarkPost(postId, userId, workspaceId) {
    try {
      const result = await query(
        'DELETE FROM post_bookmarks WHERE post_id = $1 AND user_id = $2 AND workspace_id = $3 RETURNING *',
        [postId, userId, workspaceId]
      );
      if (result.rows.length === 0) {
        throw new Error('Bookmark not found');
      }
      return result.rows[0];
    } catch (error) {
      log.error('Error unbookmarking post:', error);
      throw error;
    }
  }

  async getBookmarks(userId, workspaceId, limit = 20, offset = 0) {
    try {
      const result = await query(
        `SELECT pb.*, up.username, up.display_name, up.avatar_url
         FROM post_bookmarks pb
         JOIN user_profiles up ON pb.user_id = up.user_id
         WHERE pb.user_id = $1 AND pb.workspace_id = $2
         ORDER BY pb.created_at DESC
         LIMIT $3 OFFSET $4`,
        [userId, workspaceId, limit, offset]
      );
      return result.rows;
    } catch (error) {
      log.error('Error getting bookmarks:', error);
      throw error;
    }
  }

  async isBookmarked(postId, userId, workspaceId) {
    try {
      const result = await query(
        'SELECT id FROM post_bookmarks WHERE post_id = $1 AND user_id = $2 AND workspace_id = $3',
        [postId, userId, workspaceId]
      );
      return result.rows.length > 0;
    } catch (error) {
      log.error('Error checking bookmark status:', error);
      throw error;
    }
  }

  // ===== AGGREGATED STATS =====

  async getPostStats(postId, workspaceId) {
    try {
      const [likesCount, repliesCount, repostsCount, quotesCount] = await Promise.all([
        this.getLikesCount(postId, workspaceId),
        this.getRepliesCount(postId, workspaceId),
        this.getRepostsCount(postId, workspaceId),
        this.getQuotesCount(postId, workspaceId)
      ]);

      return {
        likes_count: likesCount,
        replies_count: repliesCount,
        reposts_count: repostsCount,
        quotes_count: quotesCount
      };
    } catch (error) {
      log.error('Error getting post stats:', error);
      throw error;
    }
  }
}

module.exports = new PostActionsService();
