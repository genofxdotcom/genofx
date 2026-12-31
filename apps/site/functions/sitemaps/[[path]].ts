/**
 * Sitemap sub-files — served from R2 (genofx-sitemaps bucket)
 *
 * Matches any path under /sitemaps/ using the catch-all [[path]] route.
 * R2 key: sitemaps/<captured-path>
 *
 * Examples:
 *   /sitemaps/sitemap-blogs.xml         ->  R2: sitemaps/sitemap-blogs.xml
 *   /sitemaps/blog/sitemap-blog-1.xml   ->  R2: sitemaps/blog/sitemap-blog-1.xml
 *
 * Binding: SITEMAPS (R2 bucket genofx-sitemaps, defined in wrangler.toml)
 */

export const onRequest: PagesFunction<{ SITEMAPS: R2Bucket }> = async (context) => {
  try {
    const pathSegments = context.params.path as string[];
    if (!pathSegments || pathSegments.length === 0) {
      return new Response('Not found', { status: 404 });
    }

    const r2Key = 'sitemaps/' + pathSegments.join('/');
    const object = await context.env.SITEMAPS.get(r2Key);

    if (!object) {
      return new Response('Sitemap file not found', { status: 404 });
    }

    return new Response(object.body, {
      headers: {
        'Content-Type': 'application/xml; charset=utf-8',
        'Cache-Control': 'public, max-age=3600, s-maxage=7200',
        'X-Robots-Tag': 'noindex',
      },
    });
  } catch {
    return new Response('Error loading sitemap', { status: 500 });
  }
};
