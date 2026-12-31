'use strict';
/**
 * linkPreviewService.js — Link Preview Service
 *
 * Fetches Open Graph tags from URLs, falls back to <title> and <meta description>,
 * caches results in link_preview_cache table with 24h TTL.
 * Max 3 previews per message.
 *
 * Requirements: 3.2, 3.4, 3.5, 3.6, 3.7
 */

const db = require('../config/db');

const MAX_PREVIEWS_PER_MESSAGE = 3;
const FETCH_TIMEOUT_MS = 5000;
const CACHE_TTL_HOURS = 24;

// ── URL extraction ──────────────────────────────────────────────────────────

/**
 * Extract all http/https URLs from text content.
 * @param {string} content - Message text
 * @returns {string[]} Array of URLs found
 */
function extractUrlsFromContent(content) {
  if (!content || typeof content !== 'string') return [];
  const urlRegex = /https?:\/\/[^\s<>"')\]},]+/gi;
  const matches = content.match(urlRegex) || [];
  // Deduplicate
  return [...new Set(matches)];
}

// ── OG tag parsing helpers ──────────────────────────────────────────────────

/**
 * Extract content attribute from a meta tag string.
 * @param {string} html - Raw HTML
 * @param {string} property - OG property name (e.g. 'og:title')
 * @returns {string|null}
 */
function extractOgTag(html, property) {
  // Match <meta property="og:title" content="...">
  const regex = new RegExp(
    `<meta[^>]+property=["']${escapeRegex(property)}["'][^>]+content=["']([^"']*)["']`,
    'i'
  );
  const match = html.match(regex);
  if (match) return decodeHtmlEntities(match[1]);

  // Also try reversed attribute order: content before property
  const regexReversed = new RegExp(
    `<meta[^>]+content=["']([^"']*)["'][^>]+property=["']${escapeRegex(property)}["']`,
    'i'
  );
  const matchReversed = html.match(regexReversed);
  if (matchReversed) return decodeHtmlEntities(matchReversed[1]);

  return null;
}

/**
 * Extract <title> tag content as fallback.
 */
function extractTitle(html) {
  const match = html.match(/<title[^>]*>([^<]*)<\/title>/i);
  return match ? decodeHtmlEntities(match[1].trim()) : null;
}

/**
 * Extract <meta name="description"> content as fallback.
 */
function extractMetaDescription(html) {
  const regex = /<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i;
  const match = html.match(regex);
  if (match) return decodeHtmlEntities(match[1]);

  // Reversed attribute order
  const regexReversed = /<meta[^>]+content=["']([^"']*)["'][^>]+name=["']description["']/i;
  const matchReversed = html.match(regexReversed);
  if (matchReversed) return decodeHtmlEntities(matchReversed[1]);

  return null;
}

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function decodeHtmlEntities(str) {
  if (!str) return str;
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'")
    .replace(/&#x2F;/g, '/');
}

// ── Cache operations ────────────────────────────────────────────────────────

/**
 * Check cache for a URL preview.
 * @param {string} url
 * @returns {Object|null} Cached preview or null
 */
async function getCachedPreview(url) {
  try {
    const result = await db.query(
      `SELECT title, description, image_url
       FROM link_preview_cache
       WHERE url = $1 AND expires_at > NOW()
       LIMIT 1`,
      [url]
    );
    if (result.rows.length > 0) {
      const row = result.rows[0];
      return {
        title: row.title,
        description: row.description,
        imageUrl: row.image_url
      };
    }
    return null;
  } catch (err) {
    console.error('[linkPreviewService] Cache read error:', err.message);
    return null;
  }
}

/**
 * Store a preview in the cache.
 * @param {string} url
 * @param {Object} preview - { title, description, imageUrl }
 */
async function setCachedPreview(url, preview) {
  try {
    await db.query(
      `INSERT INTO link_preview_cache (url, title, description, image_url, fetched_at, expires_at)
       VALUES ($1, $2, $3, $4, NOW(), NOW() + INTERVAL '${CACHE_TTL_HOURS} hours')
       ON CONFLICT (url) DO UPDATE SET
         title = EXCLUDED.title,
         description = EXCLUDED.description,
         image_url = EXCLUDED.image_url,
         fetched_at = NOW(),
         expires_at = NOW() + INTERVAL '${CACHE_TTL_HOURS} hours'`,
      [url, preview.title || null, preview.description || null, preview.imageUrl || null]
    );
  } catch (err) {
    console.error('[linkPreviewService] Cache write error:', err.message);
  }
}

// ── Main fetch function ─────────────────────────────────────────────────────

/**
 * Fetch link preview data for a URL.
 * Checks cache first, fetches OG tags with 5s timeout, falls back to <title>/<meta>.
 *
 * @param {string} url - The URL to preview
 * @returns {Object|null} { title, description, imageUrl } or null on failure
 */
async function fetchPreview(url) {
  if (!url || typeof url !== 'string') return null;

  try {
    // 1. Check cache first
    const cached = await getCachedPreview(url);
    if (cached) return cached;

    // 2. Fetch the URL with timeout
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

    let response;
    try {
      response = await fetch(url, {
        signal: controller.signal,
        headers: {
          'User-Agent': 'GenofXBot/1.0 (+https://genofx.com)',
          'Accept': 'text/html,application/xhtml+xml'
        },
        redirect: 'follow'
      });
    } catch (fetchErr) {
      clearTimeout(timeoutId);
      console.warn('[linkPreviewService] Fetch failed for', url, fetchErr.message);
      return null;
    }
    clearTimeout(timeoutId);

    if (!response.ok) {
      console.warn('[linkPreviewService] Non-OK response for', url, response.status);
      return null;
    }

    // Only process HTML responses
    const contentType = response.headers.get('content-type') || '';
    if (!contentType.includes('text/html') && !contentType.includes('application/xhtml')) {
      return null;
    }

    // Read only first 50KB to avoid large payloads
    const reader = response.body?.getReader();
    if (!reader) return null;

    let html = '';
    const decoder = new TextDecoder();
    const maxBytes = 50 * 1024;
    let bytesRead = 0;

    while (bytesRead < maxBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      html += decoder.decode(value, { stream: true });
      bytesRead += value.length;
    }
    reader.cancel().catch(() => {});

    // 3. Try OG tags first
    let title = extractOgTag(html, 'og:title');
    let description = extractOgTag(html, 'og:description');
    let imageUrl = extractOgTag(html, 'og:image');

    // 4. Fallback to <title> and <meta description>
    if (!title) {
      title = extractTitle(html);
    }
    if (!description) {
      description = extractMetaDescription(html);
    }

    // If we got nothing useful, return null
    if (!title && !description && !imageUrl) {
      return null;
    }

    const preview = {
      title: title || null,
      description: description || null,
      imageUrl: imageUrl || null
    };

    // 5. Cache the result
    await setCachedPreview(url, preview);

    return preview;
  } catch (err) {
    console.error('[linkPreviewService] Error fetching preview for', url, err.message);
    return null;
  }
}

/**
 * Fetch previews for all URLs in message content, limited to MAX_PREVIEWS_PER_MESSAGE.
 *
 * @param {string} content - Message text content
 * @returns {Array<Object>} Array of { url, title, description, imageUrl }
 */
async function fetchPreviewsForContent(content) {
  const urls = extractUrlsFromContent(content);
  if (urls.length === 0) return [];

  // Limit to max previews
  const urlsToFetch = urls.slice(0, MAX_PREVIEWS_PER_MESSAGE);

  const results = [];
  for (const url of urlsToFetch) {
    try {
      const preview = await fetchPreview(url);
      if (preview) {
        results.push({ url, ...preview });
      }
    } catch (err) {
      console.warn('[linkPreviewService] Preview fetch failed for', url, err.message);
    }
  }

  return results;
}

module.exports = {
  fetchPreview,
  extractUrlsFromContent,
  fetchPreviewsForContent,
  MAX_PREVIEWS_PER_MESSAGE,
  // Exported for testing
  extractOgTag,
  extractTitle,
  extractMetaDescription
};
