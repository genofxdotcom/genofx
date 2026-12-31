/**
 * docsRoutes — public documentation access for MCP/CLI/agents (GEO).
 * Serves the CMS docs + blog content as JSON + text, plus llms.txt-style discovery.
 * These endpoints are PUBLIC (no auth) — docs are not secrets.
 */
const router = require('express').Router();
const { log } = require('../utils/logger');

const CONTENT_WORKER = process.env.CONTENT_WORKER_URL || 'https://genofx-healthcheck.genofx.workers.dev';

async function fetchContent(path) {
  try {
    const res = await fetch(`${CONTENT_WORKER}${path}`, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) return null;
    const body = await res.json();
    // the content worker wraps lists as { data: [...] } and single items as { data: {...} } or the item itself
    return body && Object.prototype.hasOwnProperty.call(body, 'data') ? body.data : body;
  } catch { return null; }
}

// GET /api/docs — all docs (public, agent-friendly)
router.get('/', async (req, res) => {
  const docs = await fetchContent('/content/doc');
  if (!docs) return res.status(502).json({ error: 'Documentation unavailable' });
  res.json({
    docs: Array.isArray(docs) ? docs.map(d => ({
      id: d.id, title: d.title, excerpt: d.excerpt, category: d.category,
      updatedAt: d.updated_at,
    })) : [],
  });
});

// GET /api/docs/:id — one doc with content (public)
router.get('/:id', async (req, res) => {
  const doc = await fetchContent(`/content/doc/${req.params.id}`);
  if (!doc) return res.status(404).json({ error: 'Document not found' });
  res.json(doc);
});

// GET /api/docs/blog — blog posts (public)
router.get('/blog/all', async (req, res) => {
  const posts = await fetchContent('/content/blog');
  res.json({ posts: Array.isArray(posts) ? posts : [] });
});

module.exports = router;
