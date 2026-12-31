/**
 * /llms.txt — dynamic, agent-friendly site map.
 *
 * Auto-assembles from: static routes + docs from the CMS + blog posts.
 * Agents always see the CURRENT content, never a stale manual file.
 */
export const onRequest: PagesFunction = async () => {
  const BASE = 'https://genofx.com';
  const CW = 'https://genofx-healthcheck.genofx.workers.dev';
  const lines: string[] = [];

  lines.push(`# GenofX — one agent, one balance, every cloud service.`);
  lines.push(`# Build functions, pages, databases, email, hosting — all on one meter.`);
  lines.push('');
  lines.push('## Core');
  lines.push(`- [Home](${BASE}): Start building with the AI agent`);
  lines.push(`- [Pricing](${BASE}/pricing): Pay-once credits, per-use billing, no subscriptions`);
  lines.push(`- [Docs](${BASE}/docs): Full product documentation`);
  lines.push(`- [MCP](${BASE}/mcp): Connect any AI tool to GenofX (Claude, Cursor, Codex, Windsurf)`);
  lines.push(`- [CLI](${BASE}/cli): Deploy from the terminal`);
  lines.push(`- [Changelog](${BASE}/changelog): What's new`);
  lines.push(`- [Blog](${BASE}/blog): Engineering and product updates`);
  lines.push(`- [Security](${BASE}/security): How we protect your data`);
  lines.push(`- [Pricing text](${BASE}/pricing.txt): Machine-readable pricing`);
  lines.push('');

  // Docs
  try {
    const res = await fetch(`${CW}/content/doc`, { signal: AbortSignal.timeout(5000) });
    if (res.ok) {
      const docs = await res.json();
      if (Array.isArray(docs) && docs.length) {
        lines.push('## Documentation');
        for (const d of docs) {
          if (d?.id) lines.push(`- [${d.title || d.id}](${BASE}/docs/${d.id}): ${d.excerpt || d.title || ''}`);
        }
        lines.push('');
      }
    }
  } catch {}

  // Blog posts
  try {
    const res = await fetch(`${CW}/content/blog`, { signal: AbortSignal.timeout(5000) });
    if (res.ok) {
      const posts = await res.json();
      if (Array.isArray(posts) && posts.length) {
        lines.push('## Blog');
        for (const p of posts) {
          if (p?.id) lines.push(`- [${p.title || p.id}](${BASE}/blog/${p.id}): ${p.excerpt || ''}`);
        }
        lines.push('');
      }
    }
  } catch {}

  lines.push('## API');
  lines.push(`- All endpoints at api.genofx.com — Bearer token auth (JWT or MCP token)`);
  lines.push(`- MCP tools: 52+ (functions, pages, hosting, database, email, workers, marketplace)`);
  lines.push(`- CLI: genofx mcp call <tool> --json '<args>' — full MCP parity`);
  lines.push('');

  return new Response(lines.join('\n'), {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, max-age=1800, s-maxage=3600',
    },
  });
};
