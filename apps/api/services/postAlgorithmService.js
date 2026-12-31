/**
 * Post Algorithm Service
 * Calculates trending and hot topic scores for community posts
 */

const db = require('../config/database');
const redis = require('../config/redis');

const CACHE_TTL = 3600; // 1 hour in seconds

/**
 * Calculate trending score for a post
 * Formula: (views * 0.1) + (likes * 0.3) + (comments * 0.4) + (shares * 0.2)
 * With time decay for posts older than 7 days
 */
function calculateTrendingScore(metrics) {
  const { views = 0, likes = 0, comments = 0, shares = 0, createdAt } = metrics;

  const viewsWeight = 0.1;
  const likesWeight = 0.3;
  const commentsWeight = 0.4;
  const sharesWeight = 0.2;

  const baseScore =
    (views * viewsWeight) +
    (likes * likesWeight) +
    (comments * commentsWeight) +
    (shares * sharesWeight);

  // Apply time decay: posts older than 7 days get lower scores
  const ageInDays = (Date.now() - new Date(createdAt).getTime()) / (1000 * 60 * 60 * 24);
  const timeDecay = Math.max(0.1, 1 - (ageInDays / 7) * 0.5);

  return baseScore * timeDecay;
}

/**
 * Calculate hot topic score
 * Formula: (comment_count * 0.6) + (unique_participants * 0.4)
 * With recency boost for recent activity
 */
function calculateHotTopicScore(commentCount, uniqueParticipants, lastActivityTime) {
  const commentWeight = 0.6;
  const participantWeight = 0.4;

  const baseScore =
    (commentCount * commentWeight) +
    (uniqueParticipants * participantWeight);

  // Apply recency boost: topics with recent activity get higher scores
  const minutesSinceActivity = (Date.now() - new Date(lastActivityTime).getTime()) / (1000 * 60);
  const recencyBoost = Math.max(0.5, 1 + (Math.log(minutesSinceActivity + 1) / 100));

  return baseScore * recencyBoost;
}

/**
 * Calculate and store post algorithm scores
 */
async function calculatePostAlgorithmScores() {
  try {
    // Get all posts with their metrics
    const query = `
      SELECT 
        p.id,
        p.created_at,
        COALESCE(COUNT(DISTINCT pv.id), 0) as views,
        COALESCE(SUM(CASE WHEN pl.type = 'like' THEN 1 ELSE 0 END), 0) as likes,
        COALESCE(COUNT(DISTINCT pc.id), 0) as comments,
        COALESCE(SUM(CASE WHEN pl.type = 'share' THEN 1 ELSE 0 END), 0) as shares
      FROM posts p
      LEFT JOIN post_views pv ON p.id = pv.post_id
      LEFT JOIN post_likes pl ON p.id = pl.post_id
      LEFT JOIN post_comments pc ON p.id = pc.post_id
      WHERE p.created_at > NOW() - INTERVAL '30 days'
      GROUP BY p.id, p.created_at
    `;

    const result = await db.query(query);
    const posts = result.rows;

    // Calculate and store trending scores
    for (const post of posts) {
      const trendingScore = calculateTrendingScore({
        views: parseInt(post.views),
        likes: parseInt(post.likes),
        comments: parseInt(post.comments),
        shares: parseInt(post.shares),
        createdAt: post.created_at,
      });

      await db.query(
        `INSERT INTO post_algorithm_scores (post_id, trending_score, calculated_at)
         VALUES ($1, $2, NOW())
         ON CONFLICT (post_id) DO UPDATE SET
         trending_score = $2,
         calculated_at = NOW()`,
        [post.id, trendingScore]
      );
    }

    // Get all topics with their metrics
    const topicsQuery = `
      SELECT 
        t.id,
        COALESCE(COUNT(DISTINCT pc.id), 0) as comment_count,
        COALESCE(COUNT(DISTINCT pc.user_id), 0) as unique_participants,
        COALESCE(MAX(pc.created_at), t.created_at) as last_activity_time
      FROM topics t
      LEFT JOIN post_comments pc ON t.id = pc.topic_id
      GROUP BY t.id, t.created_at
    `;

    const topicsResult = await db.query(topicsQuery);
    const topics = topicsResult.rows;

    // Calculate and store hot topic scores
    for (const topic of topics) {
      const hotScore = calculateHotTopicScore(
        parseInt(topic.comment_count),
        parseInt(topic.unique_participants),
        topic.last_activity_time
      );

      await db.query(
        `INSERT INTO post_algorithm_scores (topic_id, hot_score, calculated_at)
         VALUES ($1, $2, NOW())
         ON CONFLICT (topic_id) DO UPDATE SET
         hot_score = $2,
         calculated_at = NOW()`,
        [topic.id, hotScore]
      );
    }

    // Clear cache
    await redis.del('trending_posts');
    await redis.del('hot_topics');

    console.log('Post algorithm scores calculated successfully');
  } catch (error) {
    console.error('Error calculating post algorithm scores:', error);
    throw error;
  }
}

/**
 * Get trending posts
 */
async function getTrendingPosts(limit = 10) {
  try {
    // Try to get from cache
    const cacheKey = `trending_posts:${limit}`;
    const cached = await redis.get(cacheKey);
    if (cached) {
      return JSON.parse(cached);
    }

    // Get from database
    const query = `
      SELECT 
        p.id,
        p.title,
        p.excerpt,
        p.author_id,
        u.name as author,
        p.image_url,
        p.created_at,
        COALESCE(COUNT(DISTINCT pv.id), 0) as views,
        COALESCE(SUM(CASE WHEN pl.type = 'like' THEN 1 ELSE 0 END), 0) as likes,
        COALESCE(COUNT(DISTINCT pc.id), 0) as comments,
        pas.trending_score
      FROM posts p
      LEFT JOIN users u ON p.author_id = u.id
      LEFT JOIN post_views pv ON p.id = pv.post_id
      LEFT JOIN post_likes pl ON p.id = pl.post_id
      LEFT JOIN post_comments pc ON p.id = pc.post_id
      LEFT JOIN post_algorithm_scores pas ON p.id = pas.post_id
      WHERE p.created_at > NOW() - INTERVAL '30 days'
      GROUP BY p.id, u.name, pas.trending_score
      ORDER BY pas.trending_score DESC NULLS LAST
      LIMIT $1
    `;

    const result = await db.query(query, [limit]);
    const posts = result.rows;

    // Cache the results
    await redis.setex(cacheKey, CACHE_TTL, JSON.stringify(posts));

    return posts;
  } catch (error) {
    console.error('Error getting trending posts:', error);
    throw error;
  }
}

/**
 * Get hot topics
 */
async function getHotTopics(limit = 10) {
  try {
    // Try to get from cache
    const cacheKey = `hot_topics:${limit}`;
    const cached = await redis.get(cacheKey);
    if (cached) {
      return JSON.parse(cached);
    }

    // Get from database
    const query = `
      SELECT 
        t.id,
        t.name,
        t.description,
        COALESCE(COUNT(DISTINCT pc.id), 0) as discussion_count,
        COALESCE(COUNT(DISTINCT p.id), 0) as post_count,
        COALESCE(MAX(pc.created_at), t.created_at) as last_activity_time,
        pas.hot_score
      FROM topics t
      LEFT JOIN post_comments pc ON t.id = pc.topic_id
      LEFT JOIN posts p ON t.id = p.topic_id
      LEFT JOIN post_algorithm_scores pas ON t.id = pas.topic_id
      GROUP BY t.id, pas.hot_score
      ORDER BY pas.hot_score DESC NULLS LAST
      LIMIT $1
    `;

    const result = await db.query(query, [limit]);
    const topics = result.rows;

    // Cache the results
    await redis.setex(cacheKey, CACHE_TTL, JSON.stringify(topics));

    return topics;
  } catch (error) {
    console.error('Error getting hot topics:', error);
    throw error;
  }
}

/**
 * Get post algorithm scores
 */
async function getPostAlgorithmScores(postId) {
  try {
    const query = `
      SELECT * FROM post_algorithm_scores
      WHERE post_id = $1
    `;

    const result = await db.query(query, [postId]);
    return result.rows[0] || null;
  } catch (error) {
    console.error('Error getting post algorithm scores:', error);
    throw error;
  }
}

module.exports = {
  calculatePostAlgorithmScores,
  getTrendingPosts,
  getHotTopics,
  getPostAlgorithmScores,
  calculateTrendingScore,
  calculateHotTopicScore,
};
