/**
 * Cloudflare Pages Middleware — Bot prerendering
 * 
 * Detects search engine crawlers and injects critical SEO content
 * into the HTML response so bots can index the page without JS execution.
 * 
 * Normal users get the SPA as-is (React hydrates over the injected content).
 */

const BOT_UA = /googlebot|bingbot|yandex|baiduspider|duckduckbot|slurp|facebookexternalhit|twitterbot|linkedinbot|embedly|showyou|outbrain|pinterest|applebot/i;

// AI Agents (GEO: Generative Engine Optimization) — serve text-only docs/blog
const AI_AGENT_UA = /GPTBot|ClaudeBot|Claude-Web|PerplexityBot|Google-Extended|Applebot-Extended|Bytespider|CCBot|ChatGPT-User|cohere-ai/i;

const CONTENT_WORKER = 'https://genofx-healthcheck.genofx.workers.dev';

/**
 * Serve docs/blog as PLAIN TEXT to AI agents — no JS, no HTML wrapper, just the content.
 * The agent gets the actual article text, perfectly readable for RAG/embedding.
 */
async function serveAgentText(url: URL): Promise<Response | null> {
  const ua = url; // pathname check
  const path = url.pathname;

  // /docs — serve all docs as a text index
  if (path === '/docs' || path === '/docs/') {
    try {
      const res = await fetch(`${CONTENT_WORKER}/content/doc`, { signal: AbortSignal.timeout(5000) });
      if (res.ok) {
        const docs = await res.json();
        const text = ['# GenofX Documentation', ''];
        if (Array.isArray(docs)) {
          for (const d of docs) {
            text.push(`## ${d.title || d.id}`, '');
            if (d.excerpt) text.push(d.excerpt);
            if (d.content) {
              // strip markdown/HTML from content for clean text
              const clean = String(d.content).replace(/<[^>]+>/g, '').replace(/[#*_`>]/g, '');
              text.push(clean.slice(0, 2000));
            }
            text.push('');
          }
        }
        return new Response(text.join('\n'), {
          headers: { 'Content-Type': 'text/plain; charset=utf-8', 'X-Agent-Mode': 'text' },
        });
      }
    } catch {}
    return null;
  }

  // /docs/:id — serve one doc as text
  const docMatch = path.match(/^\/docs\/([\w-]+)/);
  if (docMatch) {
    try {
      const res = await fetch(`${CONTENT_WORKER}/content/doc/${docMatch[1]}`, { signal: AbortSignal.timeout(5000) });
      if (res.ok) {
        const d = await res.json();
        const text = [`# ${d.title || docMatch[1]}`, '', String(d.content || '').replace(/<[^>]+>/g, ''), ''].join('\n');
        return new Response(text, {
          headers: { 'Content-Type': 'text/plain; charset=utf-8', 'X-Agent-Mode': 'text' },
        });
      }
    } catch {}
    return null;
  }

  // /blog/:slug — serve one post as text
  const blogMatch = path.match(/^\/blog\/([\w-]+)/);
  if (blogMatch) {
    try {
      const res = await fetch(`${CONTENT_WORKER}/content/blog/${blogMatch[1]}`, { signal: AbortSignal.timeout(5000) });
      if (res.ok) {
        const p = await res.json();
        const text = [`# ${p.title || blogMatch[1]}`, '', String(p.content || '').replace(/<[^>]+>/g, ''), ''].join('\n');
        return new Response(text, {
          headers: { 'Content-Type': 'text/plain; charset=utf-8', 'X-Agent-Mode': 'text' },
        });
      }
    } catch {}
    return null;
  }

  return null;
}

// Pre-built content for key pages (SEO-critical). Describes only services that run today.
// The pitch line is the one shared description (see src/lib/pitch.ts): Agent Friendly Cloud provider.
const PITCH = 'Agent Friendly Cloud provider';
const PAGE_CONTENT: Record<string, { title: string; description: string; h1: string; body: string }> = {
  '/': {
    title: 'GenofX — Agent Friendly Cloud provider',
    description: PITCH,
    h1: 'Deploy anything. Just describe it.',
    body: `<p>${PITCH}. Hosting, functions, pages, databases and storage in one place, pay as you go.</p>
<h2>Services</h2>
<ul>
<li>Hosting — Git repositories and Docker images, run as live apps in a region you choose.</li>
<li>Functions — Serverless code with its own HTTPS URL, cron schedules and bindings.</li>
<li>Pages — Static sites and framework apps built from your repository.</li>
<li>Database — SQLite databases with migrations that run at deploy time.</li>
<li>Storage — Object storage priced per gigabyte-month.</li>
</ul>
<h2>Pricing</h2>
<p>One price list for every account. Credits never expire.</p>`,
  },
  '/pricing': {
    title: 'Pricing — GenofX',
    description: PITCH,
    h1: 'Pricing',
    body: `<p>One price list for every account. Pay as you go: top up credits when you need them. Credits never expire. Hosting is billed by the hour while an app runs.</p>`,
  },
  '/about': {
    title: 'About — GenofX',
    description: PITCH,
    h1: 'About GenofX',
    body: '<p>GenofX is an agent friendly cloud provider. Hosting, functions, pages, databases and storage, with a CLI and an MCP endpoint for AI agents. The platform code is public.</p>',
  },
  '/docs': {
    title: 'Documentation — GenofX',
    description: PITCH,
    h1: 'GenofX Documentation',
    body: '<p>Guides for hosting, functions, pages, databases, storage, the CLI and the MCP endpoint.</p>',
  },
  '/blog': {
    title: 'Blog — GenofX',
    description: PITCH,
    h1: 'GenofX Blog',
    body: '<p>Product updates and engineering notes from the GenofX team.</p>',
  },
};

export const onRequest: PagesFunction = async (context) => {
  const { request } = context;
  const ua = request.headers.get('user-agent') || '';
  const url = new URL(request.url);
  const path = url.pathname;

  // AI AGENT (GEO): serve docs/blog as text-only to agent UAs — before any HTML
  if (AI_AGENT_UA.test(ua) && /^\/(docs|blog)/.test(path)) {
    const agentResponse = await serveAgentText(url);
    if (agentResponse) return agentResponse;
  }

  // Only intercept for bots on pages we have content for
  if (!BOT_UA.test(ua)) {
    return context.next();
  }

  const pageData = PAGE_CONTENT[path] || PAGE_CONTENT[path.replace(/\/$/, '')];
  if (!pageData) {
    return context.next();
  }

  // Get the original HTML response
  const response = await context.next();
  const html = await response.text();

  // Inject SEO content into the HTML
  const injectedHtml = html
    .replace(/<title>[^<]*<\/title>/, `<title>${pageData.title}</title>`)
    .replace(
      /<meta name="description"[^>]*>/,
      `<meta name="description" content="${pageData.description}" />`
    )
    .replace(
      '<div id="root"></div>',
      `<div id="root"><main><h1>${pageData.h1}</h1>${pageData.body}</main></div>`
    );

  return new Response(injectedHtml, {
    status: 200,
    headers: {
      ...Object.fromEntries(response.headers.entries()),
      'Content-Type': 'text/html; charset=utf-8',
      'X-Prerender': 'bot',
    },
  });
};
