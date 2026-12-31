/**
 * GenofX Pages Router — serves static sites from R2 with deployment isolation.
 * Auto-deployed by .github/workflows/deploy-workers.yml
 *
 * Deployed on: *.genofx.page
 *  {slug}.genofx.page                          → current deployment (or legacy flat prefix)
 *  preview-{slug}-{hash8}.genofx.page         → a specific deployment (pre-activate preview)
 *
 * Features: _redirects + _headers (Netlify/CF-Pages grammar), SPA fallback, custom
 * 404, immutable asset caching, /api/* proxy to the site's edge function, cached
 * slug resolution (60s in-isolate).
 */

interface Env {
  R2_BUCKET: R2Bucket;
}

import { errorPage } from '../shared/errorPages';

const RESOLVE_TTL_MS = 60_000;
const cache = new Map<string, { at: number; data: any }>();

export default {
  async fetch(request: Request, env: Env, ctx?: ExecutionContext): Promise<Response> {
    try {
      const res = await handle(request, env);
      // Page views: successful HTML page loads on a live site. Reported in the background, never blocks the page.
      if (ctx && request.method === 'GET' && res.status === 200 && (res.headers.get('content-type') || '').includes('text/html')) {
        const url = new URL(request.url);
        const host = url.hostname;
        if (host.endsWith('.genofx.page') && host !== 'genofx.page' && !url.pathname.startsWith('/api')) {
          const slug = host.slice(0, -'.genofx.page'.length);
          if (!slug.startsWith('preview-')) ctx.waitUntil(reportHit(request, slug, url.pathname, res.headers.get('content-length')));
        }
      }
      return res;
    } catch {
      return errorPage('pages', 500);
    }
  },
};

interface Site {
  user_id: string;
  slug: string;
  current_deployment_id?: string | null; // active deployment (null/absent = legacy flat prefix)
  deployment_id?: string | null;          // set for preview labels
  preview_of?: string | null;              // when serving a preview: the site slug
  api_function_id?: string | null;
  spa?: boolean;                           // false for static sites: unknown paths are 404, not index.html
}

async function handle(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const hostname = url.hostname;

  if (hostname === 'genofx.page' || hostname === 'www.genofx.page') {
    return new Response('GenofX Pages — Deploy static sites at genofx.page. Visit https://dash.genofx.com to get started.', {
      status: 200, headers: { 'Content-Type': 'text/plain' },
    });
  }
  if (!hostname.endsWith('.genofx.page')) return errorPage('pages', 404);
  const label = hostname.slice(0, -'.genofx.page'.length);

  // Only GET/HEAD serve static content; other methods on /api still proxy below.
  const site = await resolveSite(label);
  if (site === 'error') return errorPage('pages', 502);
  if (!site) return errorPage('pages', 404);

  // Edge API: {site}.genofx.page/api/* answered by the site's GenofX function.
  if (url.pathname === '/api' || url.pathname.startsWith('/api/')) return proxyApi(request, url, site.api_function_id);

  // R2 base: isolated deploy dir when we have a deployment id, else legacy flat prefix
  const dep = site.deployment_id || site.current_deployment_id;
  const base = dep
    ? `pages/${site.user_id}/${site.preview_of || site.slug}/deploys/${dep}/`
    : `pages/${site.user_id}/${site.slug}/`;

  // _redirects (cached per base). Netlify semantics: forced rules beat files;
  // non-forced rules apply only when no file matches — but BEFORE the SPA fallback.
  const rules = await readRedirects(env, base);
  const forced = rules.find((r) => r.force && matchPath(r.from, url.pathname));
  if (forced) return applyRedirect(request, env, forced, base, site, url);

  // exact file → directory index (NOT the SPA fallback yet)
  const served = await findFile(env, base, url.pathname);
  if (served) return applyHeaders(env, request, served, base, url.pathname);

  const shadowed = rules.find((r) => !r.force && matchPath(r.from, url.pathname));
  if (shadowed) return applyRedirect(request, env, shadowed, base, site, url);

  // SPA fallback → custom 404 → plain 404. A missing FILE (a path with an extension: /assets/app.js, /logo.png)
  // is never answered with index.html: the browser refuses HTML served as a script or an image, and the page goes blank.
  // Only extensionless paths (client-side routes such as /about) fall back to index.html.
  const lastSegment = url.pathname.split('/').pop() || '';
  const looksLikeFile = /\.[a-z0-9]{1,8}$/i.test(lastSegment);
  const spa = looksLikeFile || site.spa === false ? null : await env.R2_BUCKET.get(base + 'index.html');
  if (spa) return applyHeaders(env, request, new Response(spa.body, { status: 200, headers: { 'Content-Type': 'text/html', 'Cache-Control': 'no-cache', 'X-GenofX-Site': 'spa-fallback' } }), base, url.pathname);
  const custom404 = await env.R2_BUCKET.get(base + '404.html');
  if (custom404) return new Response(custom404.body, { status: 404, headers: { 'Content-Type': 'text/html', 'Cache-Control': 'no-cache' } });
  return errorPage('pages', 404);
}

// ─── File serving ─────────────────────────────────────────────────────────────
/** Exact file → directory index ONLY. null when nothing matches (callers then try
 *  redirect rules, the SPA fallback, and the custom 404 in that order). */
async function findFile(env: Env, base: string, pathname: string): Promise<Response | null> {
  const filePath = pathname === '/' ? 'index.html' : pathname.slice(1);
  let object = await env.R2_BUCKET.get(base + filePath);
  const extensionless = !filePath.split('/').pop()!.includes('.');
  // clean URLs: /new serves new.html (the file wins over a folder of the same name)
  if (!object && extensionless && filePath) object = await env.R2_BUCKET.get(base + filePath + '.html');
  if (!object && extensionless) {
    const idx = filePath.endsWith('/') ? `${filePath}index.html` : `${filePath}/index.html`;
    object = await env.R2_BUCKET.get(base + idx);
  }
  if (!object) return null;
  const isAsset = /\.(js|css|png|jpg|jpeg|gif|svg|webp|woff2?|ttf|eot|ico)$/i.test(filePath);
  const isHashed = /\.[a-f0-9]{8,}\./i.test(filePath);
  const cacheControl = isAsset && isHashed ? 'public, max-age=31536000, immutable' : isAsset ? 'public, max-age=86400' : 'public, max-age=60';
  return new Response(object.body, {
    status: 200,
    headers: { 'Content-Type': object.httpMetadata?.contentType || 'application/octet-stream', 'Cache-Control': cacheControl },
  });
}

/** Internal rewrite target (200-redirect rules): exact file → SPA fallback. */
async function serveFile(env: Env, base: string, pathname: string): Promise<Response | null> {
  const exact = await findFile(env, base, pathname);
  if (exact) return exact;
  const spa = await env.R2_BUCKET.get(base + 'index.html');
  return spa ? new Response(spa.body, { status: 200, headers: { 'Content-Type': 'text/html', 'Cache-Control': 'no-cache', 'X-GenofX-Site': 'spa-fallback' } }) : null;
}

// ─── _redirects / _headers (Netlify grammar subset: splats, status, force, 200-rewrite) ───
interface RedirectRule { from: string; to: string; status: number; force: boolean }

async function readRedirects(env: Env, base: string): Promise<RedirectRule[]> {
  const hit = cache.get('r:' + base);
  if (hit && Date.now() - hit.at < RESOLVE_TTL_MS) return hit.data;
  let rules: RedirectRule[] = [];
  const f = await env.R2_BUCKET.get(base + '_redirects');
  if (f) rules = parseRedirects(await f.text());
  cache.set('r:' + base, { at: Date.now(), data: rules });
  return rules;
}

function parseRedirects(text: string): RedirectRule[] {
  const out: RedirectRule[] = [];
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const parts = line.split(/\s+/);
    if (parts.length < 2 || !parts[0].startsWith('/')) continue;
    const [from, to, statusPart] = parts;
    const force = statusPart ? statusPart.endsWith('!') : false;
    const statusStr = statusPart ? statusPart.replace(/!$/, '') : '';
    const isUrl = /^https?:\/\//i.test(to);
    const status = statusStr ? parseInt(statusStr, 10) || 0 : isUrl ? 301 : 200;
    out.push({ from, to, status: status || (isUrl ? 301 : 200), force });
  }
  return out;
}

/** from "/blog/*" matches "/blog/x"; "/exact" matches exactly. Returns splat for :splat. */
/** A redirect pattern compiled: `*` is the splat, `:name` a placeholder. Names are in capture order. */
function compileFrom(from: string): { re: RegExp; names: string[] } {
  const names: string[] = [];
  let re = '';
  for (const part of from.split(/(\*|:[A-Za-z_][A-Za-z0-9_]*)/)) {
    if (part === '*') { re += '(.*)'; names.push('splat'); }
    else if (/^:[A-Za-z_]/.test(part)) { re += '([^/]+)'; names.push(part.slice(1)); }
    else re += part.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
  }
  return { re: new RegExp('^' + re + '/?$'), names };
}

function matchPath(from: string, pathname: string): RegExpMatchArray | null {
  return pathname.match(compileFrom(from).re);
}

async function applyRedirect(request: Request, env: Env, rule: RedirectRule, base: string, site: Site, url: URL): Promise<Response> {
  const { re, names } = compileFrom(rule.from);
  const m = url.pathname.match(re);
  const params: Record<string, string> = {};
  names.forEach((n, i) => { params[n] = m ? decodeURIComponent(m[i + 1] || '') : ''; });
  // placeholders in the target: :splat and every :name of the pattern (longest names first, so :id does not eat :idx)
  const target = rule.to.replace(/:([A-Za-z_][A-Za-z0-9_]*)/g, (whole, n) => (n in params ? encodeURIComponent(params[n]) : whole));
  if (rule.status === 200 && !/^https?:\/\//i.test(target)) {
    // rewrite: serve the target path internally (one level — no redirect chains)
    const rewritten = await serveFile(env, base, target.startsWith('/') ? target : '/' + target);
    return rewritten || errorPage('pages', 404);
  }
  const status = [301, 302, 307, 308].includes(rule.status) ? rule.status : 301;
  const loc = target.startsWith('/') ? `https://${site.preview_of || site.slug}.genofx.page${target}` : target;
  return new Response(null, { status, headers: { Location: loc } });
}

async function applyHeaders(env: Env, request: Request, response: Response, base: string, pathname: string): Promise<Response> {
  const hit = cache.get('h:' + base);
  let blocks: { for: string; values: Record<string, string> }[] | undefined = hit && Date.now() - hit.at < RESOLVE_TTL_MS ? hit.data : undefined;
  if (!blocks) {
    const f = await env.R2_BUCKET.get(base + '_headers');
    blocks = f ? parseHeaders(await f.text()) : [];
    cache.set('h:' + base, { at: Date.now(), data: blocks });
  }
  const out = new Headers(response.headers);
  for (const b of blocks) {
    const m = pathname.match(new RegExp('^' + b.for.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '(.*)') + '$'));
    if (m) for (const [k, v] of Object.entries(b.values)) out.set(k, v);
  }
  return new Response(response.body, { status: response.status, headers: out });
}

function parseHeaders(text: string): { for: string; values: Record<string, string> }[] {
  const out: { for: string; values: Record<string, string> }[] = [];
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    if (line.startsWith('/')) { out.push({ for: line, values: {} }); continue; }
    const sep = line.indexOf(':');
    if (sep === -1 || !out.length) continue;
    out[out.length - 1].values[line.slice(0, sep).trim()] = line.slice(sep + 1).trim();
  }
  return out;
}

// ─── Site resolution (cached 60s per isolate) ──────────────────────────────────
async function resolveSite(label: string): Promise<Site | null | 'error'> {
  const key = 's:' + label;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < RESOLVE_TTL_MS) return hit.data;
  let data: Site | null | 'error' = null;
  try {
    const r = await fetch(`https://api.genofx.com/api/pages/resolve?slug=${encodeURIComponent(label)}`);
    if (r.ok) {
      const d = await r.json() as any;
      data = d.site || null;
    } else if (r.status !== 404) data = 'error';
  } catch { data = 'error'; }
  cache.set(key, { at: Date.now(), data });
  return data;
}

// ─── Edge API proxy ────────────────────────────────────────────────────────────
const HOP = ['host', 'connection', 'content-length', 'cf-connecting-ip', 'cf-ipcountry', 'cf-ray', 'cf-visitor', 'x-forwarded-proto', 'x-real-ip'];
async function proxyApi(request: Request, url: URL, functionId?: string | null): Promise<Response> {
  if (!functionId) {
    return new Response(JSON.stringify({ error: 'This site has no API. Link a function to it in Pages -> Edge functions.' }), {
      status: 404, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    });
  }
  const rest = url.pathname.slice('/api'.length) || '/';
  const target = `https://function.genofx.com/${functionId}${rest}${url.search}`;
  const headers = new Headers();
  request.headers.forEach((v, k) => { if (!HOP.includes(k.toLowerCase())) headers.set(k, v); });
  headers.set('X-Forwarded-Host', url.hostname);
  const ip = request.headers.get('CF-Connecting-IP'); if (ip) headers.set('X-Real-IP', ip);
  const hasBody = !['GET', 'HEAD'].includes(request.method);
  try {
    const r = await fetch(target, { method: request.method, headers, body: hasBody ? await request.arrayBuffer() : undefined, redirect: 'manual' });
    const out = new Headers(r.headers);
    out.set('Cache-Control', out.get('Cache-Control') || 'no-store');
    out.set('X-GenofX-Edge', 'api');
    return new Response(r.body, { status: r.status, headers: out });
  } catch {
    return new Response(JSON.stringify({ error: 'The API is unreachable right now' }), { status: 502, headers: { 'Content-Type': 'application/json' } });
  }
}

// Daily-salted visitor hash: the same visitor counts once per day, and the IP itself is never stored.
async function reportHit(request: Request, slug: string, path: string, contentLength: string | null): Promise<void> {
  try {
    const day = new Date().toISOString().slice(0, 10);
    const ip = request.headers.get('CF-Connecting-IP') || '';
    const ua = request.headers.get('User-Agent') || '';
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${day}|${ip}|${ua}`));
    const visitor = Array.from(new Uint8Array(digest)).slice(0, 12).map((b) => b.toString(16).padStart(2, '0')).join('');
    await fetch('https://api.genofx.com/api/pages/hit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ slug, path, visitor, bytes: contentLength ? parseInt(contentLength, 10) || 0 : 0 }),
    });
  } catch {
    // analytics must never affect serving
  }
}
