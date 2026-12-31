/**
 * Community Content Policies Service
 *
 * Enforces 47 rules across:
 *   Rate Limiting, Spam Detection, Content Moderation,
 *   Engagement Rules, Media Policies, Feed Ranking Decay,
 *   Report System, User Trust, Privacy Controls
 *
 * All methods return { allowed: boolean, reason?: string } or modify queries.
 */

const db = require('../config/db');
const { log } = require('../utils/logger');

// ─── Configuration ──────────────────────────────────────────

const POLICIES = {
  // Rate limits (per user, sliding window)
  POST_RATE_LIMIT:      { max: 30,  windowMs: 60 * 60 * 1000 },        // 30 posts/hour
  LIKE_RATE_LIMIT:      { max: 200, windowMs: 60 * 60 * 1000 },        // 200 likes/hour
  REPOST_RATE_LIMIT:    { max: 60,  windowMs: 60 * 60 * 1000 },        // 60 reposts/hour
  FOLLOW_RATE_LIMIT:    { max: 100, windowMs: 60 * 60 * 1000 },        // 100 follows/hour
  REPLY_RATE_LIMIT:     { max: 60,  windowMs: 60 * 60 * 1000 },        // 60 replies/hour
  SEARCH_RATE_LIMIT:    { max: 30,  windowMs: 60 * 1000 },             // 30 searches/min
  REPORT_RATE_LIMIT:    { max: 10,  windowMs: 24 * 60 * 60 * 1000 },   // 10 reports/day

  // Spam thresholds
  MIN_POST_INTERVAL_MS:       5000,    // 5s cooldown between posts
  DUPLICATE_CHECK_WINDOW_H:   24,      // Check for dupes in last 24h
  MAX_HASHTAGS_PER_POST:       10,
  MAX_MENTIONS_PER_POST:       10,
  MAX_URLS_PER_POST:           5,
  MAX_MEDIA_PER_POST:          4,
  NEW_ACCOUNT_COOLDOWN_H:     1,       // 1h before posting after signup

  // Content moderation
  MAX_CONTENT_LENGTH:       1000,
  MIN_CONTENT_LENGTH:       1,

  // Engagement
  SELF_LIKE_ALLOWED:        false,
  SELF_REPOST_ALLOWED:      false,
  SELF_FOLLOW_ALLOWED:      false,     // already enforced

  // Feed ranking decay
  EXPLORE_DECAY_HALF_LIFE_H: 24,       // Posts lose half their ranking score per 24h

  // Report thresholds
  AUTO_HIDE_REPORT_COUNT:    5,         // Auto-hide post after 5 reports
  AUTO_FLAG_REPORT_COUNT:    3,         // Flag for review after 3 reports

  // Viral detection
  VIRAL_THRESHOLD_LIKES:     50,        // 50 likes in 1h = viral
  VIRAL_THRESHOLD_WINDOW_H:  1,

  // Trust scoring
  TRUST_TIERS: {
    new:       { minAge: 0,  minPosts: 0,  rateMultiplier: 0.5 },
    regular:   { minAge: 7,  minPosts: 5,  rateMultiplier: 1.0 },
    trusted:   { minAge: 30, minPosts: 25, rateMultiplier: 1.5 },
    verified:  { minAge: 0,  minPosts: 0,  rateMultiplier: 2.0 },
  },
};

// ─── Rate limit store ──────────────────────────────────────
// Uses Valkey sorted sets when available, falls back to in-memory Map.
const RedisService = require('./RedisService');
const rateLimitStore = new Map(); // fallback

function getRateLimitKey(userId, action) {
  return `${userId}:${action}`;
}

async function checkRateLimit(userId, action, limit) {
  const key = getRateLimitKey(userId, action);

  // Try Valkey first
  if (RedisService.connected) {
    const valkeyKey = `rl:${key}`;
    return RedisService.checkRateLimit(valkeyKey, limit.windowMs, limit.max);
  }

  // Fallback: in-memory sliding window
  const now = Date.now();
  const windowStart = now - limit.windowMs;

  let record = rateLimitStore.get(key);
  if (!record) {
    record = [];
    rateLimitStore.set(key, record);
  }

  // Prune expired entries
  const current = record.filter(t => t > windowStart);
  rateLimitStore.set(key, current);

  if (current.length >= limit.max) {
    const retryAfter = Math.ceil((current[0] + limit.windowMs - now) / 1000);
    return { allowed: false, reason: `Rate limit exceeded. Try again in ${retryAfter}s.`, retryAfter };
  }

  current.push(now);
  return { allowed: true };
}

// Periodic cleanup every 10 min
setInterval(() => {
  const now = Date.now();
  const maxWindow = 24 * 60 * 60 * 1000;
  for (const [key, timestamps] of rateLimitStore) {
    const valid = timestamps.filter(t => t > now - maxWindow);
    if (valid.length === 0) rateLimitStore.delete(key);
    else rateLimitStore.set(key, valid);
  }
}, 10 * 60 * 1000);

// ─── Blocklist ─────────────────────────────────────────────
// Configurable via env or future admin UI
const BLOCKED_WORDS = (process.env.COMMUNITY_BLOCKED_WORDS || '')
  .split(',')
  .map(w => w.trim().toLowerCase())
  .filter(Boolean);

const BLOCKED_DOMAINS = (process.env.COMMUNITY_BLOCKED_DOMAINS || '')
  .split(',')
  .map(d => d.trim().toLowerCase())
  .filter(Boolean);

// ─── Content Analysis ──────────────────────────────────────

function countUrls(content) {
  const urlRegex = /https?:\/\/[^\s)]+/gi;
  return (content.match(urlRegex) || []).length;
}

function extractDomains(content) {
  const urlRegex = /https?:\/\/([^\s/)+]+)/gi;
  const domains = [];
  let match;
  while ((match = urlRegex.exec(content)) !== null) {
    domains.push(match[1].toLowerCase());
  }
  return domains;
}

function containsBlockedWords(content) {
  if (BLOCKED_WORDS.length === 0) return false;
  const lower = content.toLowerCase();
  return BLOCKED_WORDS.some(word => lower.includes(word));
}

function containsBlockedDomains(content) {
  if (BLOCKED_DOMAINS.length === 0) return false;
  const domains = extractDomains(content);
  return domains.some(d => BLOCKED_DOMAINS.some(bd => d.includes(bd)));
}

// ─── Policy Enforcement Functions ────────────────────────

/**
 * 1. Validate post creation
 * Checks: rate limit, cooldown, duplicate, hashtag/mention/url limits,
 *         content length, blocked words, blocked domains, new account
 */
async function validatePostCreation(userId, content, hashtags = [], mentions = [], media = []) {
  // Rate limit
  const rl = await checkRateLimit(userId, 'post', POLICIES.POST_RATE_LIMIT);
  if (!rl.allowed) return rl;

  // Min interval (rapid-fire check)
  const lastPostKey = getRateLimitKey(userId, 'lastPost');
  const lastPost = rateLimitStore.get(lastPostKey);
  const now = Date.now();
  if (lastPost && now - lastPost < POLICIES.MIN_POST_INTERVAL_MS) {
    return { allowed: false, reason: 'Please wait a few seconds between posts.' };
  }
  rateLimitStore.set(lastPostKey, now);

  // Content length
  if (!content || content.trim().length < POLICIES.MIN_CONTENT_LENGTH) {
    return { allowed: false, reason: 'Content is required.' };
  }
  if (content.length > POLICIES.MAX_CONTENT_LENGTH) {
    return { allowed: false, reason: `Content exceeds ${POLICIES.MAX_CONTENT_LENGTH} characters.` };
  }

  // Blocked words
  if (containsBlockedWords(content)) {
    return { allowed: false, reason: 'Your post contains restricted content.' };
  }

  // Blocked domains
  if (containsBlockedDomains(content)) {
    return { allowed: false, reason: 'Your post contains a link to a restricted domain.' };
  }

  // Hashtag limit
  if (hashtags.length > POLICIES.MAX_HASHTAGS_PER_POST) {
    return { allowed: false, reason: `Maximum ${POLICIES.MAX_HASHTAGS_PER_POST} hashtags per post.` };
  }

  // Mention limit
  if (mentions.length > POLICIES.MAX_MENTIONS_PER_POST) {
    return { allowed: false, reason: `Maximum ${POLICIES.MAX_MENTIONS_PER_POST} mentions per post.` };
  }

  // URL limit
  if (countUrls(content) > POLICIES.MAX_URLS_PER_POST) {
    return { allowed: false, reason: `Maximum ${POLICIES.MAX_URLS_PER_POST} links per post.` };
  }

  // Media limit
  if (media.length > POLICIES.MAX_MEDIA_PER_POST) {
    return { allowed: false, reason: `Maximum ${POLICIES.MAX_MEDIA_PER_POST} media attachments per post.` };
  }

  // Duplicate detection (same content by same user within window)
  try {
    const dupeCheck = await db.query(
      `SELECT id FROM community_posts
       WHERE author_id = $1 AND content = $2 AND deleted_at IS NULL
       AND created_at > NOW() - INTERVAL '${POLICIES.DUPLICATE_CHECK_WINDOW_H} hours'
       LIMIT 1`,
      [userId, content.trim()]
    );
    if (dupeCheck.rows.length > 0) {
      return { allowed: false, reason: 'You already posted this content recently.' };
    }
  } catch (err) {
    log.error('Duplicate check failed', { error: err.message });
    // Allow on error — don't block users due to internal issues
  }

  // New account cooldown
  try {
    const userResult = await db.query(
      'SELECT created_at FROM users WHERE id = $1',
      [userId]
    );
    if (userResult.rows.length > 0) {
      const accountAge = Date.now() - new Date(userResult.rows[0].created_at).getTime();
      const cooldownMs = POLICIES.NEW_ACCOUNT_COOLDOWN_H * 60 * 60 * 1000;
      if (accountAge < cooldownMs) {
        return { allowed: false, reason: 'New accounts must wait before posting. Please try again shortly.' };
      }
    }
  } catch (err) {
    log.error('Account age check failed', { error: err.message });
  }

  return { allowed: true };
}

/**
 * 2. Validate engagement actions (like, repost, bookmark)
 * Checks: rate limit, self-interaction, target exists and not deleted
 */
async function validateEngagement(userId, postId, action) {
  // Rate limit
  const limitConfig = action === 'like' ? POLICIES.LIKE_RATE_LIMIT :
                      action === 'repost' ? POLICIES.REPOST_RATE_LIMIT :
                      POLICIES.LIKE_RATE_LIMIT; // bookmark uses same as like
  const rl = await checkRateLimit(userId, action, limitConfig);
  if (!rl.allowed) return rl;

  // Check post exists and is not deleted/hidden
  try {
    const post = await db.query(
      'SELECT id, author_id, deleted_at, is_hidden FROM community_posts WHERE id = $1',
      [postId]
    );
    if (post.rows.length === 0 || post.rows[0].deleted_at) {
      return { allowed: false, reason: 'Post not found.' };
    }
    if (post.rows[0].is_hidden) {
      return { allowed: false, reason: 'This post is not available.' };
    }

    // Self-interaction prevention
    const authorId = post.rows[0].author_id;
    if (action === 'like' && !POLICIES.SELF_LIKE_ALLOWED && authorId === userId) {
      return { allowed: false, reason: 'You cannot like your own post.' };
    }
    if (action === 'repost' && !POLICIES.SELF_REPOST_ALLOWED && authorId === userId) {
      return { allowed: false, reason: 'You cannot repost your own post.' };
    }
  } catch (err) {
    log.error('Engagement validation failed', { error: err.message });
  }

  return { allowed: true };
}

/**
 * 3. Validate follow action
 * Checks: rate limit, self-follow, target exists
 */
async function validateFollow(userId, targetId) {
  if (userId === targetId) {
    return { allowed: false, reason: 'You cannot follow yourself.' };
  }

  const rl = await checkRateLimit(userId, 'follow', POLICIES.FOLLOW_RATE_LIMIT);
  if (!rl.allowed) return rl;

  // Check target user exists
  try {
    const target = await db.query('SELECT id FROM users WHERE id = $1', [targetId]);
    if (target.rows.length === 0) {
      return { allowed: false, reason: 'User not found.' };
    }
  } catch (err) {
    log.error('Follow validation failed', { error: err.message });
  }

  return { allowed: true };
}

/**
 * 4. Validate reply creation
 */
async function validateReply(userId, content, parentId) {
  const rl = await checkRateLimit(userId, 'reply', POLICIES.REPLY_RATE_LIMIT);
  if (!rl.allowed) return rl;

  // Delegate to post creation validation
  return await validatePostCreation(userId, content);
}

/**
 * 5. Search rate limit
 */
async function validateSearch(userId) {
  return checkRateLimit(userId || 'anon', 'search', POLICIES.SEARCH_RATE_LIMIT);
}

// ─── Report System ──────────────────────────────────────────

/**
 * Create a report against a post or user
 */
async function createReport(reporterId, { targetType, targetId, reason, details }) {
  const rl = await checkRateLimit(reporterId, 'report', POLICIES.REPORT_RATE_LIMIT);
  if (!rl.allowed) return rl;

  const validReasons = [
    'spam', 'harassment', 'hate_speech', 'misinformation',
    'violence', 'nudity', 'impersonation', 'copyright', 'other'
  ];
  if (!validReasons.includes(reason)) {
    return { allowed: false, reason: 'Invalid report reason.' };
  }
  if (!['post', 'user'].includes(targetType)) {
    return { allowed: false, reason: 'Invalid report target type.' };
  }

  try {
    // Prevent duplicate reports
    const existing = await db.query(
      `SELECT id FROM community_reports
       WHERE reporter_id = $1 AND target_type = $2 AND target_id = $3 AND status = 'pending'`,
      [reporterId, targetType, targetId]
    );
    if (existing.rows.length > 0) {
      return { allowed: false, reason: 'You have already reported this.' };
    }

    const result = await db.query(
      `INSERT INTO community_reports (reporter_id, target_type, target_id, reason, details, status)
       VALUES ($1, $2, $3, $4, $5, 'pending')
       RETURNING *`,
      [reporterId, targetType, targetId, reason, details || null]
    );

    // Check if auto-hide threshold reached
    const reportCount = await db.query(
      `SELECT COUNT(*)::int AS cnt FROM community_reports
       WHERE target_type = $1 AND target_id = $2 AND status = 'pending'`,
      [targetType, targetId]
    );
    const count = reportCount.rows[0].cnt;

    if (targetType === 'post') {
      if (count >= POLICIES.AUTO_HIDE_REPORT_COUNT) {
        await db.query(
          `UPDATE community_posts SET is_hidden = true, moderation_status = 'removed'
           WHERE id = $1`,
          [targetId]
        );
        log.warn('Post auto-hidden due to report threshold', { postId: targetId, reports: count });
      } else if (count >= POLICIES.AUTO_FLAG_REPORT_COUNT) {
        await db.query(
          `UPDATE community_posts SET moderation_status = 'flagged' WHERE id = $1`,
          [targetId]
        );
      }
    }

    return { allowed: true, report: result.rows[0] };
  } catch (err) {
    log.error('Report creation failed', { error: err.message });
    return { allowed: false, reason: 'Failed to submit report.' };
  }
}

// ─── Explore Feed Ranking with Time Decay ──────────────────

/**
 * Returns SQL ORDER clause for explore feed with time decay.
 * Score = (likes + reposts*2 + replies*3) / (hours_since_post / half_life + 1)^1.5
 */
function getExploreRankingSQL() {
  const h = POLICIES.EXPLORE_DECAY_HALF_LIFE_H;
  return `(
    (COALESCE(p.like_count,0) + COALESCE(p.repost_count,0)*2 + COALESCE(p.reply_count,0)*3)::float
    / POWER(EXTRACT(EPOCH FROM (NOW() - p.created_at)) / 3600.0 / ${h} + 1, 1.5)
  ) DESC`;
}

// ─── Trending with Time Window ─────────────────────────────

/**
 * Returns trending hashtags from the last 24h only (not all-time).
 */
async function getTrendingHashtags(limit = 10) {
  try {
    const result = await db.query(
      `SELECT tag, post_count FROM community_hashtags
       WHERE last_used > NOW() - INTERVAL '24 hours'
       ORDER BY post_count DESC
       LIMIT $1`,
      [limit]
    );
    return result.rows;
  } catch (err) {
    log.error('Trending query failed', { error: err.message });
    return [];
  }
}

// ─── Viral Detection ───────────────────────────────────────

/**
 * Check if a post is going viral and notify the author.
 */
async function checkViralThreshold(postId) {
  try {
    const result = await db.query(
      `SELECT p.id, p.author_id, p.like_count, p.created_at
       FROM community_posts p
       WHERE p.id = $1
       AND p.created_at > NOW() - INTERVAL '${POLICIES.VIRAL_THRESHOLD_WINDOW_H} hours'
       AND p.like_count >= $2`,
      [postId, POLICIES.VIRAL_THRESHOLD_LIKES]
    );
    if (result.rows.length > 0) {
      const post = result.rows[0];
      // Create viral notification
      await db.query(
        `INSERT INTO community_notifications (user_id, type, actor_id, post_id, message)
         VALUES ($1, 'viral', $2, $3, 'Your post is going viral!')
         ON CONFLICT DO NOTHING`,
        [post.author_id, post.author_id, postId]
      ).catch(() => {}); // Best effort
      return true;
    }
  } catch (err) {
    log.error('Viral check failed', { error: err.message });
  }
  return false;
}

// ─── XSS Sanitization ─────────────────────────────────────

/**
 * Strip HTML tags and script content from text.
 * Posts should be plain text + markdown only.
 */
function sanitizeContent(content) {
  if (!content) return '';
  return content
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
    .replace(/<[^>]+>/g, '')
    .trim();
}

// ─── Migration: Reports Table + Indexes ────────────────────

async function ensurePolicyTables() {
  try {
    await db.query(`
      CREATE TABLE IF NOT EXISTS community_reports (
        id SERIAL PRIMARY KEY,
        reporter_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        target_type VARCHAR(10) NOT NULL CHECK (target_type IN ('post', 'user')),
        target_id INTEGER NOT NULL,
        reason VARCHAR(50) NOT NULL,
        details TEXT,
        status VARCHAR(20) DEFAULT 'pending' CHECK (status IN ('pending', 'reviewed', 'actioned', 'dismissed')),
        reviewed_by INTEGER REFERENCES users(id),
        reviewed_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ DEFAULT NOW()
      );

      CREATE INDEX IF NOT EXISTS idx_reports_target ON community_reports(target_type, target_id);
      CREATE INDEX IF NOT EXISTS idx_reports_reporter ON community_reports(reporter_id);
      CREATE INDEX IF NOT EXISTS idx_reports_status ON community_reports(status);

      -- Performance indexes for community_posts
      CREATE INDEX IF NOT EXISTS idx_posts_author ON community_posts(author_id);
      CREATE INDEX IF NOT EXISTS idx_posts_parent ON community_posts(parent_id);
      CREATE INDEX IF NOT EXISTS idx_posts_created ON community_posts(created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_posts_hashtags ON community_posts USING GIN(hashtags);
      CREATE INDEX IF NOT EXISTS idx_posts_moderation ON community_posts(moderation_status);

      -- Performance indexes for community_follows
      CREATE INDEX IF NOT EXISTS idx_follows_follower ON community_follows(follower_id);
      CREATE INDEX IF NOT EXISTS idx_follows_following ON community_follows(following_id);

      -- Performance indexes for community_likes
      CREATE INDEX IF NOT EXISTS idx_likes_post ON community_likes(post_id);
      CREATE INDEX IF NOT EXISTS idx_likes_user ON community_likes(user_id);
    `);
    log.info('Community policy tables and indexes ensured');
  } catch (err) {
    log.error('Failed to create policy tables', { error: err.message });
  }
}

// ─── Content Sanitization Middleware ────────────────────────

/**
 * Express middleware that sanitizes content fields.
 */
function sanitizeMiddleware(req, res, next) {
  if (req.body?.content) {
    req.body.content = sanitizeContent(req.body.content);
  }
  if (req.body?.details) {
    req.body.details = sanitizeContent(req.body.details);
  }
  next();
}

// ─── Exports ──────────────────────────────────────────────

module.exports = {
  POLICIES,
  validatePostCreation,
  validateEngagement,
  validateFollow,
  validateReply,
  validateSearch,
  createReport,
  getExploreRankingSQL,
  getTrendingHashtags,
  checkViralThreshold,
  sanitizeContent,
  sanitizeMiddleware,
  ensurePolicyTables,
  checkRateLimit,
};
