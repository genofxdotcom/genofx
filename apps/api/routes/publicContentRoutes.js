/**
 * Public Content Routes
 * No authentication required - serves published content only
 * Includes banners, featured apps, communities, etc.
 */

const express = require('express');
const router = express.Router();
const db = require('../config/database');

/**
 * Get all active banners for homepage
 * GET /api/content/banners
 */
router.get('/banners', async (req, res) => {
  try {
    const result = await db.query(
      `SELECT id, title, subtitle, image_url, link_url, link_text, bg_color, starts_at, ends_at
       FROM community_banners
       WHERE is_active = true
       AND (starts_at IS NULL OR starts_at <= NOW())
       AND (ends_at IS NULL OR ends_at >= NOW())
       ORDER BY sort_order ASC, created_at DESC`
    );
    res.json({ success: true, banners: result.rows });
  } catch (error) {
    console.error('[Public Content API] Banners error:', error);
    res.status(500).json({ error: 'Failed to load banners' });
  }
});

/**
 * Get trending posts for homepage
 * GET /api/content/posts/trending
 */
router.get('/posts/trending', async (req, res) => {
  try {
    const limit = parseInt(req.query.limit) || 4;
    const result = await db.query(
      `SELECT id, title, content, author_id, created_at, engagement_count
       FROM posts
       WHERE is_published = true
       ORDER BY engagement_count DESC, created_at DESC
       LIMIT $1`,
      [limit]
    );
    res.json({ success: true, posts: result.rows });
  } catch (error) {
    console.error('[Public Content API] Trending posts error:', error);
    res.status(500).json({ error: 'Failed to load trending posts' });
  }
});

/**
 * Get top apps for homepage
 * GET /api/content/apps/top
 */
router.get('/apps/top', async (req, res) => {
  try {
    const limit = parseInt(req.query.limit) || 12;
    const result = await db.query(
      `SELECT id, name, description, icon_url, category, rating, install_count
       FROM genofx_apps
       WHERE is_published = true
       ORDER BY rating DESC, install_count DESC
       LIMIT $1`,
      [limit]
    );
    res.json({ success: true, apps: result.rows });
  } catch (error) {
    console.error('[Public Content API] Top apps error:', error);
    res.status(500).json({ error: 'Failed to load top apps' });
  }
});

/**
 * Get top communities for homepage
 * GET /api/content/communities/top
 */
router.get('/communities/top', async (req, res) => {
  try {
    const limit = parseInt(req.query.limit) || 12;
    const result = await db.query(
      `SELECT id, name, description, avatar_url, member_count
       FROM communities
       WHERE is_published = true
       ORDER BY member_count DESC, created_at DESC
       LIMIT $1`,
      [limit]
    );
    res.json({ success: true, communities: result.rows });
  } catch (error) {
    console.error('[Public Content API] Top communities error:', error);
    res.status(500).json({ error: 'Failed to load top communities' });
  }
});

/**
 * Get suggested accounts for homepage
 * GET /api/content/users/suggestions
 */
router.get('/users/suggestions', async (req, res) => {
  try {
    const limit = parseInt(req.query.limit) || 5;
    const result = await db.query(
      `SELECT id, username, name, bio, avatar_url, follower_count
       FROM users
       WHERE is_public = true
       ORDER BY follower_count DESC, created_at DESC
       LIMIT $1`,
      [limit]
    );
    res.json({ success: true, users: result.rows });
  } catch (error) {
    console.error('[Public Content API] Suggested users error:', error);
    res.status(500).json({ error: 'Failed to load suggested users' });
  }
});

/**
 * Create a post for homepage
 * POST /api/posts
 * Requires authentication
 */
router.post('/posts', async (req, res) => {
  try {
    const { content } = req.body;
    const userId = req.user?.id || req.headers['x-user-id'];

    if (!userId) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    if (!content || content.trim().length === 0) {
      return res.status(400).json({ error: 'Content is required' });
    }

    if (content.length > 500) {
      return res.status(400).json({ error: 'Content exceeds maximum length of 500 characters' });
    }

    const result = await db.query(
      `INSERT INTO community_posts (author_id, content, is_published, created_at)
       VALUES ($1, $2, true, NOW())
       RETURNING id, author_id, content, created_at`,
      [userId, content]
    );

    res.status(201).json({ success: true, post: result.rows[0] });
  } catch (error) {
    console.error('[Public Content API] Create post error:', error);
    res.status(500).json({ error: 'Failed to create post' });
  }
});

/**
 * Follow a user
 * POST /api/users/:username/follow
 * Requires authentication
 */
router.post('/users/:username/follow', async (req, res) => {
  let client;
  try {
    const { username } = req.params;
    const currentUserId = req.user?.id || req.headers['x-user-id'];

    if (!currentUserId) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    // Validate username parameter
    if (!username || typeof username !== 'string' || username.trim().length === 0) {
      return res.status(400).json({ error: 'Invalid username parameter' });
    }

    // Get a client from the connection pool
    if (!db.pool) {
      return res.status(503).json({ error: 'Database connection unavailable' });
    }

    client = await db.pool.connect();

    // Get target user
    const userResult = await client.query(
      'SELECT id FROM users WHERE username = $1',
      [username]
    );

    if (userResult.rows.length === 0) {
      client.release();
      return res.status(404).json({ error: 'User not found' });
    }

    const targetUserId = userResult.rows[0].id;

    if (currentUserId === targetUserId) {
      client.release();
      return res.status(400).json({ error: 'Cannot follow yourself' });
    }

    // Check if already following
    const followResult = await client.query(
      'SELECT id FROM user_follows WHERE follower_id = $1 AND following_id = $2',
      [currentUserId, targetUserId]
    );

    if (followResult.rows.length > 0) {
      client.release();
      return res.status(400).json({ error: 'Already following this user' });
    }

    // Create follow relationship
    await client.query(
      'INSERT INTO user_follows (follower_id, following_id, created_at) VALUES ($1, $2, NOW())',
      [currentUserId, targetUserId]
    );

    client.release();
    res.json({ success: true, message: 'Following user' });
  } catch (error) {
    if (client) {
      try {
        client.release();
      } catch (releaseError) {
        console.error('[Public Content API] Error releasing database client:', releaseError);
      }
    }
    
    console.error('[Public Content API] Follow user error:', error);
    
    // Provide meaningful error messages
    if (error.code === 'ECONNREFUSED') {
      return res.status(503).json({ error: 'Database connection failed' });
    }
    if (error.code === 'ETIMEDOUT') {
      return res.status(504).json({ error: 'Database query timeout' });
    }
    
    res.status(500).json({ error: 'Failed to follow user' });
  }
});

/**
 * Unfollow a user
 * DELETE /api/users/:username/follow
 * Requires authentication
 */
router.delete('/users/:username/follow', async (req, res) => {
  let client;
  try {
    const { username } = req.params;
    const currentUserId = req.user?.id || req.headers['x-user-id'];

    if (!currentUserId) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    // Validate username parameter
    if (!username || typeof username !== 'string' || username.trim().length === 0) {
      return res.status(400).json({ error: 'Invalid username parameter' });
    }

    // Get a client from the connection pool
    if (!db.pool) {
      return res.status(503).json({ error: 'Database connection unavailable' });
    }

    client = await db.pool.connect();

    // Get target user
    const userResult = await client.query(
      'SELECT id FROM users WHERE username = $1',
      [username]
    );

    if (userResult.rows.length === 0) {
      client.release();
      return res.status(404).json({ error: 'User not found' });
    }

    const targetUserId = userResult.rows[0].id;

    // Delete follow relationship
    await client.query(
      'DELETE FROM user_follows WHERE follower_id = $1 AND following_id = $2',
      [currentUserId, targetUserId]
    );

    client.release();
    res.json({ success: true, message: 'Unfollowed user' });
  } catch (error) {
    if (client) {
      try {
        client.release();
      } catch (releaseError) {
        console.error('[Public Content API] Error releasing database client:', releaseError);
      }
    }
    
    console.error('[Public Content API] Unfollow user error:', error);
    
    // Provide meaningful error messages
    if (error.code === 'ECONNREFUSED') {
      return res.status(503).json({ error: 'Database connection failed' });
    }
    if (error.code === 'ETIMEDOUT') {
      return res.status(504).json({ error: 'Database query timeout' });
    }
    
    res.status(500).json({ error: 'Failed to unfollow user' });
  }
});

/**
 * GET /api/content/:type — Generic CMS content by type
 * Returns items from cms_content table filtered by type
 */
router.get('/:type', async (req, res) => {
  const { type } = req.params;
  const allowed = ['features', 'testimonials', 'faqs', 'pricing', 'site_config'];
  if (!allowed.includes(type)) return res.status(404).json({ error: 'Not found' });
  try {
    const dbConn = require('../config/db');
    const result = await dbConn.query(
      `SELECT * FROM cms_content WHERE type = $1 AND published = true ORDER BY sort ASC`,
      [type]
    );
    res.json({ items: result.rows });
  } catch (e) {
    if (e.code === '42P01') return res.json({ items: [] });
    res.status(500).json({ error: 'Failed to load content' });
  }
});

module.exports = router;


/**
 * Get feed posts for followed users
 * GET /api/posts/feed
 * Requires authentication
 */
router.get('/feed', async (req, res) => {
  try {
    const userId = req.user?.id || req.headers['x-user-id'];
    const offset = parseInt(req.query.offset) || 0;
    const limit = parseInt(req.query.limit) || 10;

    if (!userId) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    // Show ALL community posts (not filtered by follows)
    const result = await db.query(
      `SELECT p.id, p.content, p.author_id, u.name as author_name, u.username, u.avatar_url, 
              p.created_at, COALESCE(p.like_count, 0) as like_count, 
              COALESCE(p.comment_count, 0) as comment_count, COALESCE(p.repost_count, 0) as repost_count
       FROM posts p
       JOIN users u ON p.author_id = u.id
       ORDER BY p.created_at DESC
       LIMIT $1 OFFSET $2`,
      [limit, offset]
    );

    res.json({ success: true, posts: result.rows });
  } catch (error) {
    console.error('[Public Content API] Feed error:', error);
    res.status(500).json({ error: 'Failed to load feed' });
  }
});

/**
 * Get trending topics/hashtags
 * GET /api/topics/trending
 */
router.get('/topics/trending', async (req, res) => {
  try {
    const limit = parseInt(req.query.limit) || 10;
    const result = await db.query(
      `SELECT id, hashtag, engagement_count
       FROM trending_topics
       ORDER BY engagement_count DESC
       LIMIT $1`,
      [limit]
    );
    res.json({ success: true, topics: result.rows });
  } catch (error) {
    console.error('[Public Content API] Trending topics error:', error);
    res.status(500).json({ error: 'Failed to load trending topics' });
  }
});


/**
 * Get communities with search and filter
 * GET /api/communities
 */
router.get('/communities', async (req, res) => {
  try {
    const search = req.query.search || '';
    const category = req.query.category || '';
    const limit = parseInt(req.query.limit) || 12;

    let query = `SELECT id, name, description, avatar_url, member_count, category
                 FROM communities
                 WHERE is_published = true`;
    const params = [];

    if (search) {
      query += ` AND (name ILIKE $${params.length + 1} OR description ILIKE $${params.length + 1})`;
      params.push(`%${search}%`);
    }

    if (category) {
      query += ` AND category = $${params.length + 1}`;
      params.push(category);
    }

    query += ` ORDER BY member_count DESC LIMIT $${params.length + 1}`;
    params.push(limit);

    const result = await db.query(query, params);
    res.json({ success: true, communities: result.rows });
  } catch (error) {
    console.error('[Public Content API] Communities error:', error);
    res.status(500).json({ error: 'Failed to load communities' });
  }
});

/**
 * Get community details
 * GET /api/communities/:id
 */
router.get('/communities/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const userId = req.user?.id || req.headers['x-user-id'];

    const result = await db.query(
      `SELECT id, name, description, avatar_url, member_count, created_at, category
       FROM communities
       WHERE id = $1 AND is_published = true`,
      [id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Community not found' });
    }

    const community = result.rows[0];
    let isMember = false;

    if (userId) {
      const memberResult = await db.query(
        'SELECT id FROM community_members WHERE community_id = $1 AND user_id = $2',
        [id, userId]
      );
      isMember = memberResult.rows.length > 0;
    }

    res.json({ success: true, community, isMember });
  } catch (error) {
    console.error('[Public Content API] Community details error:', error);
    res.status(500).json({ error: 'Failed to load community' });
  }
});

/**
 * Join community
 * POST /api/communities/:id/join
 */
router.post('/communities/:id/join', async (req, res) => {
  try {
    const { id } = req.params;
    const userId = req.user?.id || req.headers['x-user-id'];

    if (!userId) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    // Check if already member
    const memberResult = await db.query(
      'SELECT id FROM community_members WHERE community_id = $1 AND user_id = $2',
      [id, userId]
    );

    if (memberResult.rows.length > 0) {
      return res.status(400).json({ error: 'Already a member' });
    }

    // Add member
    await db.query(
      'INSERT INTO community_members (community_id, user_id, joined_at) VALUES ($1, $2, NOW())',
      [id, userId]
    );

    // Update member count
    await db.query(
      'UPDATE communities SET member_count = member_count + 1 WHERE id = $1',
      [id]
    );

    res.json({ success: true, message: 'Joined community' });
  } catch (error) {
    console.error('[Public Content API] Join community error:', error);
    res.status(500).json({ error: 'Failed to join community' });
  }
});

/**
 * Leave community
 * POST /api/communities/:id/leave
 */
router.post('/communities/:id/leave', async (req, res) => {
  try {
    const { id } = req.params;
    const userId = req.user?.id || req.headers['x-user-id'];

    if (!userId) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    // Remove member
    await db.query(
      'DELETE FROM community_members WHERE community_id = $1 AND user_id = $2',
      [id, userId]
    );

    // Update member count
    await db.query(
      'UPDATE communities SET member_count = GREATEST(0, member_count - 1) WHERE id = $1',
      [id]
    );

    res.json({ success: true, message: 'Left community' });
  } catch (error) {
    console.error('[Public Content API] Leave community error:', error);
    res.status(500).json({ error: 'Failed to leave community' });
  }
});

/**
 * Discover users with search and filter
 * GET /api/users/discover
 */
router.get('/users/discover', async (req, res) => {
  try {
    const search = req.query.search || '';
    const interest = req.query.interest || '';
    const limit = parseInt(req.query.limit) || 12;

    let query = `SELECT id, username, name, bio, avatar_url, follower_count
                 FROM users
                 WHERE is_public = true`;
    const params = [];

    if (search) {
      query += ` AND (name ILIKE $${params.length + 1} OR username ILIKE $${params.length + 1})`;
      params.push(`%${search}%`);
    }

    if (interest) {
      query += ` AND interests LIKE $${params.length + 1}`;
      params.push(`%${interest}%`);
    }

    query += ` ORDER BY follower_count DESC LIMIT $${params.length + 1}`;
    params.push(limit);

    const result = await db.query(query, params);
    res.json({ success: true, users: result.rows });
  } catch (error) {
    console.error('[Public Content API] Discover users error:', error);
    res.status(500).json({ error: 'Failed to load users' });
  }
});

/**
 * Get user profile
 * GET /api/users/:username
 */
router.get('/users/:username', async (req, res) => {
  let client;
  try {
    const { username } = req.params;
    const currentUserId = req.user?.id || req.headers['x-user-id'];

    // Validate username parameter
    if (!username || typeof username !== 'string' || username.trim().length === 0) {
      return res.status(400).json({ error: 'Invalid username parameter' });
    }

    // Get a client from the connection pool
    if (!db.pool) {
      return res.status(503).json({ error: 'Database connection unavailable' });
    }

    client = await db.pool.connect();

    // Query user profile
    const result = await client.query(
      `SELECT id, username, name, bio, avatar_url, banner_url, location, website, 
              follower_count, following_count, post_count, created_at
       FROM users
       WHERE username = $1`,
      [username]
    );

    if (result.rows.length === 0) {
      client.release();
      return res.status(404).json({ error: 'User not found' });
    }

    const user = result.rows[0];
    let isFollowing = false;

    // Check follow status if user is authenticated and not viewing own profile
    if (currentUserId && currentUserId !== user.id) {
      const followResult = await client.query(
        'SELECT id FROM user_follows WHERE follower_id = $1 AND following_id = $2',
        [currentUserId, user.id]
      );
      isFollowing = followResult.rows.length > 0;
    }

    client.release();
    res.json({ success: true, user, isFollowing });
  } catch (error) {
    if (client) {
      try {
        client.release();
      } catch (releaseError) {
        console.error('[Public Content API] Error releasing database client:', releaseError);
      }
    }
    
    console.error('[Public Content API] User profile error:', error);
    
    // Provide meaningful error messages
    if (error.code === 'ECONNREFUSED') {
      return res.status(503).json({ error: 'Database connection failed' });
    }
    if (error.code === 'ETIMEDOUT') {
      return res.status(504).json({ error: 'Database query timeout' });
    }
    
    res.status(500).json({ error: 'Failed to load user profile' });
  }
});
