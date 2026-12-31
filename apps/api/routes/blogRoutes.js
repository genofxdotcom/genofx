/**
 * Blog API Routes
 * Reads from blog_posts table (managed via Directus CMS)
 * 
 * GET /api/blog - List published posts
 * GET /api/blog/:slug - Single post by slug
 */
const express = require('express');
const router = express.Router();
const db = require('../config/db');
const { log } = require('../utils/logger');

const DIRECTUS_URL = process.env.DIRECTUS_URL || 'https://cms-corp.genofx.com';

/** Transform Directus file UUID to full asset URL */
function resolveImage(val) {
  if (!val) return null;
  if (typeof val === 'string' && val.startsWith('http')) return val;
  if (typeof val === 'string' && /^[0-9a-f-]{36}$/i.test(val)) {
    return `${DIRECTUS_URL}/assets/${val}`;
  }
  return val;
}

/**
 * GET /api/blog
 */
router.get('/', async (req, res) => {
  try {
    const { limit = 20, offset = 0 } = req.query;
    
    let query = `
      SELECT id, title, slug, excerpt, content, cover_image,
             author, published_at, date_created, date_updated, status, tags
      FROM blog_posts 
      WHERE status = 'published'
    `;
    const params = [];
    
    query += ` ORDER BY COALESCE(published_at, date_created) DESC`;
    params.push(parseInt(limit));
    query += ` LIMIT $${params.length}`;
    params.push(parseInt(offset));
    query += ` OFFSET $${params.length}`;

    const result = await db.query(query, params);
    
    res.json({
      posts: result.rows.map(r => ({ ...r, cover_image: resolveImage(r.cover_image) })),
      total: result.rows.length,
      hasMore: result.rows.length === parseInt(limit),
    });
  } catch (error) {
    if (error.code === '42P01' || error.code === '42703') return res.json({ posts: [], total: 0, hasMore: false });
    log.error('Error fetching blog posts:', error);
    res.status(500).json({ error: 'Failed to fetch blog posts', detail: error.message });
  }
});

/**
 * GET /api/blog/:slug
 */
router.get('/:slug', async (req, res) => {
  try {
    const { slug } = req.params;
    
    const result = await db.query(
      `SELECT id, title, slug, excerpt, content, cover_image,
              author, published_at, date_created, date_updated, status, tags
       FROM blog_posts 
       WHERE slug = $1 AND status = 'published'`,
      [slug]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Blog post not found' });
    }

    res.json({ post: { ...result.rows[0], cover_image: resolveImage(result.rows[0].cover_image) } });
  } catch (error) {
    if (error.code === '42P01' || error.code === '42703') return res.status(404).json({ error: 'Not found' });
    log.error('Error fetching blog post:', error);
    res.status(500).json({ error: 'Failed to fetch blog post' });
  }
});

module.exports = router;
