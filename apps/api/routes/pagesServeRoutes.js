/**
 * Pages Serve Routes — Fallback for serving static sites directly from R2.
 * Used until the Cloudflare Pages router Worker is deployed on *.genofx.page.
 *
 * GET /api/pages/serve/:slug/*path  — serves files from R2
 *
 * The middleware mounts this at /api/pages/serve so that slug is the first param.
 *
 * Path resolution:
 *   GET /api/pages/serve/my-site          → serves my-site/index.html
 *   GET /api/pages/serve/my-site/about     → serves my-site/about or my-site/about.html or SPA fallback
 *   GET /api/pages/serve/my-site/assets/style.css → serves raw CSS
 */

const express = require('express');
const router = express.Router();
const pages = require('../services/pagesService');

// SPA routing: try exact match, then .html, then /index.html, then SPA fallback to /index.html
async function resolveFile(slug, reqPath) {
  // Clean path
  let p = reqPath.replace(/^\//, '');

  // Resolve site first (try user_sites, then ai_projects for previews)
  const db = require('../config/db');
  let site = await pages.resolveSite(slug);
  let userId = null;

  if (!site) {
    // Try ai_projects for AI builder previews
    const { rows: projects } = await db.query(
      `SELECT id, user_id::text as user_id, preview_slug FROM ai_projects WHERE preview_slug = $1`,
      [slug]
    );
    if (projects[0]) {
      userId = projects[0].user_id;
      site = { slug, user_id: userId };
    } else {
      return null;
    }
  } else {
    userId = site.user_id;
  }

  // Root path ('') → serve index.html directly.
  if (p === '' || p === '/') {
    const idx = await pages.getFile(userId, slug, 'index.html');
    if (idx) return idx;
  }

  // Try exact path
  let f = await pages.getFile(userId, slug, p);
  if (f) return f;

  // Try adding .html
  f = await pages.getFile(userId, slug, p + '.html');
  if (f) return f;

  // Try as directory + index.html
  f = await pages.getFile(userId, slug, `${p}/index.html`);
  if (f) return f;

  // SPA fallback — serve index.html for React/Vite routing (also covers the root path).
  f = await pages.getFile(userId, slug, 'index.html');
  if (f) return f;

  return null;
}

// Mount at /api/pages/serve/:slug/*path
router.get('/:slug*', async (req, res) => {
  try {
    const slug = req.params.slug;
    const path = req.params[0] || ''; // everything after /:slug

    const file = await resolveFile(slug, path);

    if (!file) {
      // Try SPA fallback one more time
      const spaFile = await resolveFile(slug, path);
      if (!spaFile) {
        return res.status(404).type('html').send(
          `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Not Found</title>` +
          `<style>body{font-family:system-ui,sans-serif;text-align:center;padding:4rem;color:#888}` +
          `h1{font-size:1.5rem;color:#333}</style></head>` +
          `<body><h1>Site not found or still deploying</h1>` +
          `<p>The site <code>${encodeURIComponent(slug)}</code> does not exist yet,` +
          ` is still deploying, or the Pages router Worker is not configured.</p>` +
          `<p style="font-size:0.75rem;color:#bbb;margin-top:2rem">` +
          `Fallback endpoint. Full routing via *.genofx.page requires the Pages router Worker.` +
          `</p></body></html>`
        );
      }
      return res.type(spaFile.contentType).send(spaFile.body);
    }

    // Set cache for immutable assets
    const isImmutable = /\.[0-9a-f]{8,}\./.test(path) || /\.(css|js|woff2|png|jpg|jpeg|webp|gif|svg|ico)$/.test(path);
    if (isImmutable) {
      res.set('Cache-Control', 'public, max-age=31536000, immutable');
    } else {
      res.set('Cache-Control', 'public, max-age=60');
    }

    res.type(file.contentType).send(file.body);
  } catch (e) {
    console.error('[pagesServe] error', e.message);
    res.status(500).send('Internal error');
  }
});

module.exports = router;
