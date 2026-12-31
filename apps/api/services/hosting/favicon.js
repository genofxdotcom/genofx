/**
 * The favicon of a hosted app, read from its own public URL after it answers (the same rule as Pages:
 * the page's icon link, else /favicon.ico or /favicon.png; same origin only; at most 32 KB; stored as a data URL).
 * Runs in the background after a deploy, so it never delays or fails one.
 */
const db = require('../../config/db');
const { log } = require('../../utils/logger');

const MAX_BYTES = 32 * 1024;
db.query('ALTER TABLE hosting_apps ADD COLUMN IF NOT EXISTS icon_data TEXT').catch(() => {});

async function getWithTimeout(url, ms = 8000) {
  try { return await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(ms) }); } catch { return null; }
}

async function captureFavicon(baseUrl, slug) {
  try {
    const origin = new URL(baseUrl).origin;
    const page = await getWithTimeout(`${origin}/`);
    const html = page && page.ok && /text\/html/i.test(page.headers.get('content-type') || '') ? await page.text() : '';
    const link = (html.match(/<link\b[^>]*rel\s*=\s*["'][^"']*icon[^"']*["'][^>]*>/i) || [])[0];
    const href = link && ((link.match(/href\s*=\s*["']([^"']+)["']/i) || [])[1]);
    const candidates = [];
    if (href) candidates.push(new URL(href, `${origin}/`).toString());
    candidates.push(`${origin}/favicon.ico`, `${origin}/favicon.png`);
    for (const u of candidates) {
      if (new URL(u).origin !== origin) continue;           // same origin only
      const r = await getWithTimeout(u);
      if (!r || !r.ok) continue;
      const type = (r.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      if (!/^image\//.test(type)) continue;
      const buf = Buffer.from(await r.arrayBuffer());
      if (!buf.length || buf.length > MAX_BYTES) break;
      const dataUrl = `data:${type};base64,${buf.toString('base64')}`;
      await db.query(`UPDATE hosting_apps SET icon_data=$2 WHERE slug=$1 AND status!='deleted'`, [slug, dataUrl]);
      return dataUrl;
    }
    await db.query(`UPDATE hosting_apps SET icon_data=NULL WHERE slug=$1 AND status!='deleted'`, [slug]);
    return null;
  } catch (e) {
    log.warn('[hosting favicon] skipped', { slug, error: e.message });
    return null;
  }
}

/** Fire and forget: a deploy never waits for the icon. */
function captureFaviconSoon(baseUrl, slug) { captureFavicon(baseUrl, slug).catch(() => {}); }

module.exports = { captureFavicon, captureFaviconSoon };
