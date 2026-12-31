/**
 * Signed open and click tracking for newsletters. A link or pixel only works for the campaign, address and
 * URL it was made for, so the endpoints cannot be used as an open redirect or to inflate another person's stats.
 */
const crypto = require('crypto');

const SECRET = process.env.NEWSLETTER_SECRET || process.env.JWT_SECRET || 'newsletter-dev-secret';
const API = process.env.APP_URL_API || 'https://api.genofx.com';

const sig = (...parts) => crypto.createHmac('sha256', SECRET).update(parts.join('|')).digest('hex').slice(0, 32);
const same = (a, b) => typeof a === 'string' && typeof b === 'string' && a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

const openUrl = (cid, email) => `${API}/api/newsletter/o/${cid}/${encodeURIComponent(email)}/${sig(cid, email, 'open')}.gif`;
const clickUrl = (cid, email, url) => `${API}/api/newsletter/c/${cid}/${encodeURIComponent(email)}/${sig(cid, email, url)}?u=${encodeURIComponent(url)}`;
const verifyOpen = (cid, email, t) => same(String(t).replace(/\.gif$/, ''), sig(cid, email, 'open'));
const verifyClick = (cid, email, url, t) => same(t, sig(cid, email, url));

/** Rewrite http(s) links in the HTML to tracked click links (not unsubscribe links, which must stay direct). */
function trackLinks(html, cid, email) {
  return html.replace(/href="(https:\/\/[^"]+)"/g, (m, url) => {
    if (url.includes('/api/newsletter/unsubscribe')) return m;
    return `href="${clickUrl(cid, email, url)}"`;
  });
}

module.exports = { openUrl, clickUrl, verifyOpen, verifyClick, trackLinks };
