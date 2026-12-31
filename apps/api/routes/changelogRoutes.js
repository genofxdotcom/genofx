/**
 * Changelog API Routes
 * Reads from changelogs table (managed via Directus CMS)
 * 
 * GET /api/changelog - List entries (newest first)
 * GET /api/changelog/latest - Most recent entry (for popup)
 * GET /api/changelog/unseen - Entries user hasn't dismissed (auth required)
 * POST /api/changelog/:id/dismiss - Mark as seen (auth required)
 */
const express = require('express');
const router = express.Router();
const db = require('../config/db');
const { log } = require('../utils/logger');
const { requireAuth } = require('../middleware/auth');

const DIRECTUS_URL = process.env.DIRECTUS_URL || 'https://cms-corp.genofx.com';

/** Transform Directus file UUID to full asset URL */
function resolveImage(val) {
  if (!val) return null;
  if (typeof val === 'string' && val.startsWith('http')) return val;
  // UUID format: xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx
  if (typeof val === 'string' && /^[0-9a-f-]{36}$/i.test(val)) {
    return `${DIRECTUS_URL}/assets/${val}`;
  }
  return val;
}

/**
 * GET /api/changelog
 */
router.get('/', async (req, res) => {
  try {
    const { limit = 50 } = req.query;
    
    const result = await db.query(
      `SELECT id, title, slug, version, content, image, link, type, 
              COALESCE(published_at, released_at) as published_at, date_created, updated_at
       FROM changelogs 
       ORDER BY COALESCE(published_at, released_at, date_created) DESC
       LIMIT $1`,
      [parseInt(limit)]
    );

    res.json({ entries: result.rows.map(r => ({ ...r, image: resolveImage(r.image) })) });
  } catch (error) {
    if (error.code === '42P01' || error.code === '42703') return res.json({ entries: [] });
    log.error('Error fetching changelog:', error);
    res.status(500).json({ error: 'Failed to fetch changelog', detail: error.message });
  }
});

/**
 * GET /api/changelog/latest
 */
router.get('/latest', async (req, res) => {
  try {
    const result = await db.query(
      `SELECT id, title, slug, version, content, image, link, type,
              COALESCE(published_at, released_at) as published_at, date_created
       FROM changelogs 
       ORDER BY COALESCE(published_at, released_at, date_created) DESC
       LIMIT 1`
    );

    const row = result.rows[0] || null;
    res.json({ entry: row ? { ...row, image: resolveImage(row.image) } : null });
  } catch (error) {
    if (error.code === '42P01' || error.code === '42703') return res.json({ entry: null });
    log.error('Error fetching latest changelog:', error);
    res.status(500).json({ error: 'Failed to fetch latest changelog' });
  }
});

/**
 * GET /api/changelog/unseen
 * Returns changelogs the user hasn't dismissed (for popup + notification dot)
 */
router.get('/unseen', requireAuth, async (req, res) => {
  try {
    const userId = req.user.id || req.user.sub;

    const result = await db.query(
      `SELECT c.id, c.title, c.slug, c.version, c.content, c.image, c.link, c.type,
              COALESCE(c.published_at, c.released_at) as published_at, c.date_created
       FROM changelogs c
       LEFT JOIN user_changelog_seen ucs ON ucs.changelog_id = c.id AND ucs.user_id = $1
       WHERE ucs.id IS NULL
       ORDER BY COALESCE(c.published_at, c.released_at, c.date_created) DESC
       LIMIT 5`,
      [userId]
    );

    res.json({ entries: result.rows.map(r => ({ ...r, image: resolveImage(r.image) })), hasUnseen: result.rows.length > 0 });
  } catch (error) {
    // Table may not exist yet — return empty gracefully
    res.json({ entries: [], hasUnseen: false });
  }
});

/**
 * POST /api/changelog/:id/dismiss
 * Mark a changelog as seen by the user
 */
router.post('/:id/dismiss', requireAuth, async (req, res) => {
  try {
    const { id } = req.params;
    const userId = req.user.id || req.user.sub;

    await db.query(
      `INSERT INTO user_changelog_seen (user_id, changelog_id, seen_at)
       VALUES ($1, $2, NOW())
       ON CONFLICT (user_id, changelog_id) DO NOTHING`,
      [userId, parseInt(id)]
    );

    res.json({ success: true });
  } catch (error) {
    log.error('Error dismissing changelog:', error);
    res.status(500).json({ error: 'Failed to dismiss changelog' });
  }
});

module.exports = router;
