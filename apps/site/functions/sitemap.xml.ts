/**
 * /sitemap.xml — ONE consolidated sitemap.
 *
 * Dynamically assembles: static routes + docs from the CMS (D1 worker) + blog posts.
 * No more multiple XML files on R2 — one endpoint, always fresh, pulls from the DB.
 *
 * Cache: 1 hour at the edge (s-maxage), 10 min in the browser.
 */
export const onRequest: PagesFunction = async () => {
  const BASE = 'https://genofx.com';
  const CONTENT_WORKER = 'https://genofx-healthcheck.genofx.workers.dev';

  const urls: { loc: string; changefreq?: string; priority?: string; lastmod?: string }[] = [];

  // Static routes
  const staticRoutes = [
    { loc: '/', priority: '1.0', changefreq: 'daily' },
    { loc: '/pricing', priority: '0.9', changefreq: 'weekly' },
    { loc: '/mcp', priority: '0.8', changefreq: 'weekly' },
    { loc: '/cli', priority: '0.8', changefreq: 'weekly' },
    { loc: '/changelog', priority: '0.7', changefreq: 'daily' },
    { loc: '/docs', priority: '0.9', changefreq: 'daily' },
    { loc: '/blog', priority: '0.8', changefreq: 'daily' },
    { loc: '/security', priority: '0.5', changefreq: 'monthly' },
    { loc: '/privacy', priority: '0.3', changefreq: 'yearly' },
    { loc: '/terms', priority: '0.3', changefreq: 'yearly' },
    { loc: '/refund-policy', priority: '0.3', changefreq: 'yearly' },
    { loc: '/cookies', priority: '0.3', changefreq: 'yearly' },
  ];
  urls.push(...staticRoutes);

  // Marketplace: the index and one page per public catalogue app (crawlers find them here)
  try {
    const res = await fetch('https://api.genofx.com/api/marketplace', { signal: AbortSignal.timeout(5000), headers: { 'User-Agent': 'GenofX-Sitemap' } });
    if (res.ok) {
      const body = await res.json();
      urls.push({ loc: '/marketplace/', priority: '0.8', changefreq: 'daily' });
      for (const a of Array.isArray(body?.apps) ? body.apps : []) {
        if (a?.slug) urls.push({ loc: `/marketplace/${a.slug}/`, priority: '0.7', changefreq: 'weekly' });
      }
    }
  } catch { /* catalogue unavailable: the static pages still exist */ }

  // Docs from CMS
  try {
    const res = await fetch(`${CONTENT_WORKER}/content/doc`, {
      signal: AbortSignal.timeout(5000),
      headers: { 'User-Agent': 'GenofX-Sitemap' },
    });
    if (res.ok) {
      const body = await res.json();
      const docs = Array.isArray(body) ? body : (body?.data ?? []);   // the worker answers { data: [...] }
      if (Array.isArray(docs)) {
        for (const d of docs) {
          if (d?.id && !d?.no_index) {
            urls.push({
              loc: `/docs/${d.id}`,
              priority: '0.7',
              changefreq: 'weekly',
              ...(d.updated_at ? { lastmod: d.updated_at.slice(0, 10) } : {}),
            });
          }
        }
      }
    }
  } catch { /* docs unavailable — serve static routes */ }

  // Blog posts from CMS
  try {
    const res = await fetch(`${CONTENT_WORKER}/content/blog`, {
      signal: AbortSignal.timeout(5000),
      headers: { 'User-Agent': 'GenofX-Sitemap' },
    });
    if (res.ok) {
      const body = await res.json();
      const posts = Array.isArray(body) ? body : (body?.data ?? []);
      if (Array.isArray(posts)) {
        for (const p of posts) {
          if (p?.id && !p?.noindex) {
            urls.push({
              loc: `/blog/${p.id}`,
              priority: '0.7',
              changefreq: 'monthly',
              ...(p.date_created ? { lastmod: p.date_created.slice(0, 10) } : {}),
            });
          }
        }
      }
    }
  } catch { /* blog unavailable */ }

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map(u => `  <url>
    <loc>${BASE}${u.loc}</loc>
    ${u.changefreq ? `<changefreq>${u.changefreq}</changefreq>` : ''}
    ${u.priority ? `<priority>${u.priority}</priority>` : ''}
    ${u.lastmod ? `<lastmod>${u.lastmod}</lastmod>` : ''}
  </url>`).join('\n')}
</urlset>`;

  return new Response(xml, {
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'public, max-age=600, s-maxage=3600',
    },
  });
};
