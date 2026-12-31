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

// Pre-built content for key pages (SEO-critical)
const PAGE_CONTENT: Record<string, { title: string; description: string; h1: string; body: string }> = {
  '/': {
    title: 'GenofX — Ship apps by describing them',
    description: 'Describe what you want. AI builds the functions, sites, database, and email for you. Free serverless platform with conversational deployment.',
    h1: 'Ship apps by describing them.',
    body: `<p>Describe what you want. The AI builds the functions, deploys the sites, sets up the database, and configures email. You ship — it handles the rest.</p>
<h2>Services</h2>
<ul>
<li>Functions — Serverless compute on AWS Lambda. Deploy via code editor or GitHub. URL: function.genofx.com</li>
<li>Pages — Static websites on Cloudflare R2. Custom domains, auto-builds, SPA support.</li>
<li>Database — NoSQL document store with spreadsheet-like editor.</li>
<li>Email — AWS SES business email with custom domain DKIM verification.</li>
<li>AI agent chatbot — Conversational agent that creates and deploys all services.</li>
<li>Integrations — 1000+ apps via Composio.</li>
</ul>
<h2>Pricing</h2>
<p>Free: 10K function requests/month, 500MB storage, 10 AI requests. Enterprise: $15/month with 2M requests, 10GB, unlimited overage.</p>`,
  },
  '/pricing': {
    title: 'Pricing — GenofX',
    description: 'Free tier with 10K requests/month. Enterprise at $15/month with 2M requests, 10GB storage, 30 AI/day. No credit card required.',
    h1: 'Simple, transparent pricing',
    body: `<h2>Free — $0/month</h2>
<ul><li>10,000 function requests/month</li><li>500 MB storage</li><li>10 AI agent chatbot requests/month</li><li>1 email inbox</li><li>5 functions, 3 sites</li></ul>
<h2>Enterprise — $15/month</h2>
<ul><li>2,000,000 function requests/month</li><li>10 GB storage</li><li>30 AI requests/day</li><li>500 emails/day, 10 inboxes</li><li>50 functions, 20 sites</li></ul>
<h3>Overage (Enterprise, no cap)</h3>
<ul><li>Compute: $0.07 per 10K requests</li><li>Storage: $0.04/GB/month</li><li>AI: $0.03 per request</li><li>Email: $0.03 per 100 sends</li></ul>`,
  },
  '/about': {
    title: 'About — GenofX',
    description: 'GenofX is an AI-first developer platform. Build serverless apps by describing them.',
    h1: 'About GenofX',
    body: '<p>GenofX is an AI-first developer platform where you describe what you want and the AI agent builds it. Functions, sites, databases, email — all from a single conversational interface.</p>',
  },
  '/docs': {
    title: 'Documentation — GenofX',
    description: 'Learn how to use GenofX. Deploy functions, host sites, manage databases, and build with the AI agent.',
    h1: 'GenofX Documentation',
    body: '<p>Everything you need to get started with GenofX. Deploy serverless functions, host static sites, manage NoSQL databases, send business email, and build with the conversational AI agent.</p>',
  },
  '/blog': {
    title: 'Blog — GenofX',
    description: 'Product updates, engineering insights, and developer stories from the GenofX team.',
    h1: 'GenofX Blog',
    body: '<p>Product updates, engineering deep-dives, and stories from building an AI-first developer platform.</p>',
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
