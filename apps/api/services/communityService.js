/**
 * Community Service
 *
 * Business logic for community posts, likes, reposts, follows, notifications.
 * Uses the shared PostgreSQL pool from config/db.js.
 */

const db = require('../config/db');

// ─── Helper: resolve the internal user id from Cognito sub ───
// Optionally auto-upserts the user record so community never fails with 403
async function resolveUserId(cognitoSub, userAttrs = null) {
  const result = await db.query(
    'SELECT id FROM users WHERE cognito_username = $1',
    [cognitoSub]
  );
  if (result.rows[0]?.id) return result.rows[0].id;

  // User not found — if we have JWT attributes, create the record inline
  if (userAttrs) {
    try {
      const email = userAttrs.email || null;
      const fullName = userAttrs.name || userAttrs['cognito:username'] || null;
      // Derive a clean username: prefer preferred_username, then email prefix, then name slug, last resort cognito sub
      let username = userAttrs.preferred_username || null;
      if (!username && email) {
        username = email.split('@')[0].replace(/[^a-zA-Z0-9_.-]/g, '').substring(0, 30);
      }
      if (!username && fullName) {
        username = fullName.replace(/\s+/g, '_').replace(/[^a-zA-Z0-9_.-]/g, '').substring(0, 30).toLowerCase();
      }
      if (!username) {
        username = cognitoSub.substring(0, 20);
      }
      const handle = username; // Keep handle in sync with username
      const avatarUrl = userAttrs.picture || null;

      const ins = await db.query(
        `INSERT INTO users (cognito_username, email, full_name, username, handle, avatar_url, auth_provider)
         VALUES ($1, $2, $3, $4, $5, $6, 'cognito')
         ON CONFLICT (cognito_username) DO UPDATE
           SET email = COALESCE(EXCLUDED.email, users.email),
               full_name = COALESCE(EXCLUDED.full_name, users.full_name),
               username = CASE WHEN users.username IS NULL OR users.username ~ '^[0-9a-f-]{20}' THEN EXCLUDED.username ELSE users.username END,
               handle = CASE WHEN users.handle IS NULL OR users.handle ~ '^[0-9a-f-]{20}' THEN EXCLUDED.handle ELSE users.handle END,
               avatar_url = COALESCE(EXCLUDED.avatar_url, users.avatar_url),
               updated_at = CURRENT_TIMESTAMP
         RETURNING id`,
        [cognitoSub, email, fullName, username, handle, avatarUrl]
      );
      return ins.rows[0]?.id ?? null;
    } catch (err) {
      console.error('[Community] resolveUserId auto-create failed:', err.message);
    }
  }

  return null;
}

// ─── Ensure community tables exist (auto-init) ──────────────
let tablesInitialized = false;

async function ensureTables() {
  if (tablesInitialized) return;
  try {
    await db.query(`
      CREATE TABLE IF NOT EXISTS community_posts (
        id SERIAL PRIMARY KEY,
        author_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        content TEXT NOT NULL CHECK (char_length(content) BETWEEN 1 AND 1000),
        post_type VARCHAR(20) DEFAULT 'post' CHECK (post_type IN ('post','reply','repost','quote','poll','announcement')),
        parent_id INTEGER REFERENCES community_posts(id) ON DELETE SET NULL,
        quote_id INTEGER REFERENCES community_posts(id) ON DELETE SET NULL,
        thread_root_id INTEGER REFERENCES community_posts(id) ON DELETE SET NULL,
        media JSONB DEFAULT '[]',
        hashtags TEXT[] DEFAULT '{}',
        mentions TEXT[] DEFAULT '{}',
        link_preview JSONB,
        poll JSONB,
        app_id VARCHAR(100),
        like_count INT DEFAULT 0,
        repost_count INT DEFAULT 0,
        reply_count INT DEFAULT 0,
        view_count INT DEFAULT 0,
        bookmark_count INT DEFAULT 0,
        is_pinned BOOLEAN DEFAULT false,
        is_hidden BOOLEAN DEFAULT false,
        moderation_status VARCHAR(20) DEFAULT 'approved' CHECK (moderation_status IN ('approved','pending','flagged','removed')),
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW(),
        deleted_at TIMESTAMPTZ
      )
    `);
    await db.query(`CREATE TABLE IF NOT EXISTS community_likes (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      post_id INTEGER NOT NULL REFERENCES community_posts(id) ON DELETE CASCADE,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      PRIMARY KEY (user_id, post_id)
    )`);
    await db.query(`CREATE TABLE IF NOT EXISTS community_bookmarks (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      post_id INTEGER NOT NULL REFERENCES community_posts(id) ON DELETE CASCADE,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      PRIMARY KEY (user_id, post_id)
    )`);
    await db.query(`CREATE TABLE IF NOT EXISTS community_follows (
      follower_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      following_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      PRIMARY KEY (follower_id, following_id),
      CHECK (follower_id != following_id)
    )`);
    await db.query(`CREATE TABLE IF NOT EXISTS community_reposts (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      post_id INTEGER NOT NULL REFERENCES community_posts(id) ON DELETE CASCADE,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      PRIMARY KEY (user_id, post_id)
    )`);
    await db.query(`CREATE TABLE IF NOT EXISTS community_notifications (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      actor_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      type VARCHAR(30) NOT NULL CHECK (type IN ('like','reply','repost','follow','mention','quote','poll_end')),
      post_id INTEGER REFERENCES community_posts(id) ON DELETE CASCADE,
      is_read BOOLEAN DEFAULT false,
      created_at TIMESTAMPTZ DEFAULT NOW()
    )`);
    await db.query(`CREATE TABLE IF NOT EXISTS community_hashtags (
      tag VARCHAR(100) PRIMARY KEY,
      post_count INT DEFAULT 0,
      last_used TIMESTAMPTZ DEFAULT NOW()
    )`);

    // User profile extensions (safe IF NOT EXISTS)
    const alterCols = [
      "ALTER TABLE users ADD COLUMN IF NOT EXISTS handle VARCHAR(30) UNIQUE",
      "ALTER TABLE users ADD COLUMN IF NOT EXISTS banner_url TEXT",
      "ALTER TABLE users ADD COLUMN IF NOT EXISTS is_verified BOOLEAN DEFAULT false",
      "ALTER TABLE users ADD COLUMN IF NOT EXISTS follower_count INT DEFAULT 0",
      "ALTER TABLE users ADD COLUMN IF NOT EXISTS following_count INT DEFAULT 0",
      "ALTER TABLE users ADD COLUMN IF NOT EXISTS post_count INT DEFAULT 0",
      "ALTER TABLE users ADD COLUMN IF NOT EXISTS location VARCHAR(100)",
    ];
    for (const sql of alterCols) {
      try { await db.query(sql); } catch (_) { /* column may already exist */ }
    }

    tablesInitialized = true;
    console.log('[Community] ✅ Tables initialized');
  } catch (err) {
    console.error('[Community] ❌ Table init error:', err.message);
  }
}

// ─── Post helpers ────────────────────────────────────────────
function extractHashtags(text) {
  const matches = text.match(/#(\w+)/g);
  return matches ? matches.map(t => t.slice(1).toLowerCase()) : [];
}

function extractMentions(text) {
  const matches = text.match(/@(\w+)/g);
  return matches ? matches.map(m => m.slice(1).toLowerCase()) : [];
}

// ─── Serializer: build author/interaction shape ──────────────
function serializePost(row, currentUserId) {
  // Gravatar fallback — uses a consistent identicon based on user ID
  let avatarUrl = row.avatar_url || '';
  if (!avatarUrl && row.author_id) {
    // Use user ID as the gravatar hash seed — gives consistent identicons without email
    const crypto = require('crypto');
    const seed = String(row.author_id);
    const hash = crypto.createHash('md5').update(seed).digest('hex');
    avatarUrl = `https://www.gravatar.com/avatar/${hash}?s=200&d=identicon&f=y`;
  }
  return {
    id: row.id,
    content: row.content,
    post_type: row.post_type,
    parent_id: row.parent_id,
    quote_id: row.quote_id,
    thread_root_id: row.thread_root_id,
    media: row.media || [],
    hashtags: row.hashtags || [],
    mentions: row.mentions || [],
    link_preview: row.link_preview,
    poll: row.poll,
    app_id: row.app_id,
    like_count: row.like_count,
    repost_count: row.repost_count,
    reply_count: row.reply_count,
    view_count: row.view_count,
    bookmark_count: row.bookmark_count,
    is_pinned: row.is_pinned,
    created_at: row.created_at,
    updated_at: row.updated_at,
    author: {
      id: row.author_id,
      name: row.author_name || row.full_name || row.username || 'User',
      handle: row.handle || row.username || `user_${row.author_id}`,
      avatar: avatarUrl,
      verified: row.is_verified || false,
    },
    has_liked: row.has_liked || false,
    has_reposted: row.has_reposted || false,
    has_bookmarked: row.has_bookmarked || false,
  };
}

// ─── Exported service ────────────────────────────────────────
module.exports = {
  resolveUserId,
  ensureTables,
  extractHashtags,
  extractMentions,
  serializePost,
};
