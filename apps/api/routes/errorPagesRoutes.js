/**
 * Branded error pages — single source of truth is /backend/error-pages/{apps,functions,pages}.html.
 *
 *   GET /api/errors/:kind            → the page (code from ?code= or 404)
 *   GET /api/errors/:kind/:code      → the page for that HTTP status, served WITH that status
 *   kind: apps (hosting) | functions | pages     (hosting is accepted as an alias of apps)
 *
 * The designs are static HTML that fill in the code, title, explanation, "You → Edge → App" status
 * trio, host and ray id client-side from `data-code` / ?code= and location.hostname — so the SAME
 * file works whether it is served from here, by the Pages worker, by the Functions worker or by the
 * hosting proxy's error middleware (where location.hostname is the visitor's own host).
 *
 * Public, cacheable, no secrets. Optional `?path=` is not needed — functions.html reads location.
 */
const express = require('express');
const fs = require('fs');
const path = require('path');
const router = express.Router();

const DIR = path.join(__dirname, '..', 'error-pages');
const KINDS = { apps: 'apps', hosting: 'apps', functions: 'functions', pages: 'pages' };
const cache = new Map();

function load(kind) {
  if (cache.has(kind)) return cache.get(kind);
  const html = fs.readFileSync(path.join(DIR, `${kind}.html`), 'utf8');
  cache.set(kind, html);
  return html;
}

/** Stamp the status code onto <html data-code="…"> (adds the attribute if absent). */
function render(kind, code) {
  let html = load(kind);
  // Unambiguous placeholder (both the <html data-code> and the visible number) → the status code.
  if (html.includes('__GX_CODE__')) return html.split('__GX_CODE__').join(String(code));
  return html.replace(/(<html[^>]*\bdata-code=")[^"]*(")/i, `$1${code}$2`);
}

function send(req, res, kindParam, codeParam) {
  const kind = KINDS[String(kindParam || '').toLowerCase()];
  if (!kind) return res.status(404).type('text/plain').send('Unknown error page kind. Use apps, functions or pages.');
  let code = parseInt(codeParam || req.query.code, 10);
  if (!(code >= 400 && code < 600)) code = 404;
  res.status(code)
    .set('Content-Type', 'text/html; charset=utf-8')
    .set('Cache-Control', 'public, max-age=300')
    .set('X-Robots-Tag', 'noindex')
    .set('Access-Control-Allow-Origin', '*')
    .send(render(kind, code));
}

router.get('/:kind', (req, res) => send(req, res, req.params.kind, null));
router.get('/:kind/:code', (req, res) => send(req, res, req.params.kind, req.params.code));

module.exports = router;
module.exports._render = render;
