#!/usr/bin/env node
/**
 * Pages functions: a `functions/` folder in a site's repository becomes the site's /api/* (Cloudflare Pages
 * convention). This script writes one ES module that routes requests to the files:
 *
 *   functions/hello.js            -> /hello
 *   functions/api/users/[id].js   -> /api/users/:id
 *   functions/api/files/[...p].js -> /api/files/* (catch-all)
 *   functions/api/index.js        -> /api
 *
 * A file exports onRequest (any method) or onRequestGet / onRequestPost / ... (one method). Handlers receive
 * { request, env, params, waitUntil, next, data }. Files starting with "_" (such as _middleware) are skipped for now.
 *
 * Only files under functions/api/ are served. GenofX routes /api/* of a site to this worker (the router strips the
 * /api prefix before it calls the worker), so the worker matches against the path with /api put back. Files outside
 * functions/api/ are listed as skipped.
 *
 * Usage: node pages-functions.js <functions-dir> <entry-file-to-write>   (prints one line per route)
 */
const fs = require('fs');
const path = require('path');

const EXT = /\.(mjs|js|ts)$/;
const METHODS = ['Get', 'Post', 'Put', 'Patch', 'Delete', 'Head', 'Options'];

function walk(dir, base = '') {
  let out = [];
  for (const e of fs.readdirSync(path.join(dir, base), { withFileTypes: true })) {
    const rel = path.posix.join(base, e.name);
    if (e.isDirectory()) out = out.concat(walk(dir, rel));
    else if (EXT.test(e.name) && !e.name.startsWith('_') && !e.name.endsWith('.d.ts')) out.push(rel);
  }
  return out.sort();
}

/** functions/api/users/[id].js -> { pattern: '/api/users/:id', segments } */
function routeOf(rel) {
  const noExt = rel.replace(EXT, '');
  let parts = noExt.split('/').filter(Boolean);
  if (parts[parts.length - 1] === 'index') parts = parts.slice(0, -1);
  const segments = parts.map((p) => {
    const rest = /^\[\.\.\.(\w+)\]$/.exec(p);
    if (rest) return { kind: 'rest', name: rest[1] };
    const one = /^\[(\w+)\]$/.exec(p);
    if (one) return { kind: 'param', name: one[1] };
    return { kind: 'static', name: p };
  });
  const pattern = '/' + segments.map((s) => (s.kind === 'static' ? s.name : s.kind === 'param' ? ':' + s.name : '*')).join('/');
  return { pattern: pattern === '/' ? '/' : pattern.replace(/\/$/, ''), segments };
}

function generate(dir) {
  const files = walk(dir);
  const skipped = files.filter((rel) => rel.split('/')[0] !== 'api');
  const routes = files.filter((rel) => rel.split('/')[0] === 'api').map((rel) => ({ file: rel, ...routeOf(rel) }));
  // most specific first: static segments before params, params before catch-alls, longer before shorter
  const score = (r) => r.segments.reduce((n, s) => n + (s.kind === 'static' ? 4 : s.kind === 'param' ? 2 : 0), 0) * 10 + r.segments.length;
  routes.sort((a, b) => score(b) - score(a) || a.file.localeCompare(b.file));
  return { files, routes, skipped };
}

function entrySource(routes) {
  const imports = routes.map((r, i) => `import * as m${i} from ${JSON.stringify('./functions/' + r.file)};`);
  const table = routes.map((r, i) => `  { pattern: ${JSON.stringify(r.pattern)}, segments: ${JSON.stringify(r.segments)}, mod: m${i} }`);
  return `${imports.join('\n')}
const routes = [
${table.join(',\n')}
];
const METHODS = ${JSON.stringify(METHODS)};

/** Match a path against the route's segments; returns the params or null. */
function match(segments, pathname) {
  const parts = pathname.split('/').filter(Boolean);
  const params = {};
  for (let i = 0; i < segments.length; i++) {
    const s = segments[i];
    if (s.kind === 'rest') { params[s.name] = parts.slice(i).map(decodeURIComponent); return params; }
    if (i >= parts.length) return null;
    if (s.kind === 'param') params[s.name] = decodeURIComponent(parts[i]);
    else if (parts[i] !== s.name) return null;
  }
  return parts.length === segments.length ? params : null;
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    // the router forwards /api/* with the /api prefix removed; routes are written with it, so put it back
    const pathname = url.pathname === '/' ? '/api' : '/api' + url.pathname;
    const method = request.method.toUpperCase();
    let pathMatched = false;
    for (const r of routes) {
      const params = match(r.segments, pathname);
      if (!params) continue;
      pathMatched = true;
      const fn = r.mod['onRequest' + method.charAt(0) + method.slice(1).toLowerCase()] || r.mod.onRequest;
      if (typeof fn !== 'function') continue;
      const context = {
        request, env, params, data: {},
        waitUntil: (p) => ctx && ctx.waitUntil && ctx.waitUntil(p),
        next: () => new Response('Not found', { status: 404 }),
      };
      try {
        return await fn(context);
      } catch (e) {
        return new Response('Function error', { status: 500 });
      }
    }
    if (pathMatched) return new Response('Method not allowed', { status: 405, headers: { Allow: METHODS.join(', ') } });
    return new Response('Not found', { status: 404 });
  },
};
`;
}

if (require.main === module) {
  const [dir, out] = process.argv.slice(2);
  if (!dir || !out) { console.error('usage: pages-functions.js <functions-dir> <entry-file>'); process.exit(2); }
  const { files, routes, skipped } = generate(dir);
  fs.writeFileSync(out, entrySource(routes));
  for (const r of routes) console.log(`${r.pattern}  <- functions/${r.file}`);
  for (const f of skipped) console.log(`skipped: functions/${f} (only functions/api/ is served as /api/*)`);
  if (!files.length) console.log('no function files');
}

module.exports = { generate, routeOf, entrySource };
