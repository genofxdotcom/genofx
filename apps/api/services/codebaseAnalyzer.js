/**
 * codebaseAnalyzer - understand a codebase (a project's file_tree, which may hold one or several imported repos) as a
 * set of deployable UNITS, and decide for each: what it is, how to preview it, and which GenofX service runs it best.
 *
 *   unit = a folder with its own manifest (package.json, requirements.txt, go.mod, Dockerfile, compose, index.html...)
 *          or a folder of GenofX-style function handlers.
 *
 *   target service (the "easiest infrastructure that fits"):
 *     static site / SPA that builds to static files  -> pages      (CDN, no server, cheapest)
 *     GenofX function handlers                       -> functions  (serverless, per-request)
 *     SSR framework, any long-running server, Docker -> hosting    (a real container)
 *     a monorepo root / shared library               -> none       (not deployable by itself)
 *
 *   links: a frontend that reads an API base from env (VITE_API_URL, NEXT_PUBLIC_API_URL, REACT_APP_API_URL, ...) is
 *          linked to the backend unit, so the deploy planner can inject the backend's live URL and then check the call.
 *
 * Pure function of the files: no network, no DB. Used by the agent (analyze_project), the preview resolver and the
 * deploy planner, so all three agree on what the project is.
 */
'use strict';
const detector = require('./repoManifestDetector');

const MANIFESTS = ['wrangler.toml', 'wrangler.json', 'wrangler.jsonc', 'package.json', 'requirements.txt', 'pyproject.toml', 'Pipfile', 'manage.py', 'go.mod', 'Cargo.toml', 'Gemfile', 'composer.json', 'pom.xml', 'build.gradle', 'build.gradle.kts', 'deno.json', 'mix.exs', 'Dockerfile', 'Containerfile', 'docker-compose.yml', 'docker-compose.yaml', 'compose.yml', 'compose.yaml'];
const IGNORE = /(^|\/)(node_modules|\.git|dist|build|out|\.next|coverage|vendor|target|__pycache__|\.venv|venv)\//;
const SSR = new Set(['next', 'nuxt', 'sveltekit', 'remix']);
const SERVER_DEPS = ['express', 'fastify', 'koa', 'hono', '@nestjs/core', '@hapi/hapi', 'restify', 'socket.io', 'ws', 'apollo-server', '@apollo/server'];
const DEV_PORT = { vite: 5173, vue: 5173, svelte: 5173, sveltekit: 5173, astro: 4321, next: 3000, nuxt: 3000, cra: 3000, angular: 4200, gatsby: 8000, remix: 3000 };
const API_ENV = /^(VITE_|NEXT_PUBLIC_|REACT_APP_|PUBLIC_|NUXT_PUBLIC_)?[A-Z0-9_]*(API|BACKEND|SERVER|FUNCTIONS?)[A-Z0-9_]*(URL|BASE|ENDPOINT|HOST|ORIGIN)$/;
const FN_CONTRACT = /export\s+default\s+async\s+function\s+\w*\s*\(\s*request\s*,\s*bindings\s*\)/;

const dirOf = (p) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');
const rel = (root, p) => (root ? p.slice(root.length + 1) : p);
const under = (root, p) => (root ? p.startsWith(root + '/') : true);
const pj = (t) => { try { return JSON.parse(t); } catch { return null; } };

/** @param files {path: content} @returns {{units, links, summary}} */
function analyze(files = {}) {
  const paths = Object.keys(files).filter((p) => !IGNORE.test(p + '/') && !IGNORE.test(p));
  // 1) candidate roots: every folder with a manifest; plus index.html folders that sit outside any manifest unit
  const roots = new Set();
  for (const p of paths) { const base = p.split('/').pop(); if (MANIFESTS.includes(base)) roots.add(dirOf(p)); }
  const fnDirs = new Set();
  for (const p of paths) if (/\.(m?js|ts)$/.test(p) && FN_CONTRACT.test(files[p] || '')) fnDirs.add(dirOf(p));
  for (const p of paths) {
    if (!/(^|\/)index\.html?$/.test(p)) continue;
    const d = dirOf(p);
    if (![...roots].some((r) => under(r, p) && (r === d || !/(^|\/)(public|static|assets)$/.test(dirOf(rel(r, p)) || '')))) roots.add(d);
  }
  // 2) build units (deepest-first ownership: a file belongs to the closest unit root above it)
  const sorted = [...roots].sort((a, b) => b.length - a.length);
  const owner = (p) => sorted.find((r) => under(r, p) && (r === '' ? true : p.startsWith(r + '/')));
  const units = [];
  for (const root of [...roots].sort()) {
    const own = paths.filter((p) => owner(p) === root);
    const names = own.map((p) => rel(root, p));
    const contents = {}; for (const n of ['package.json', 'Dockerfile', 'Containerfile', 'docker-compose.yml', 'docker-compose.yaml', 'compose.yml', 'compose.yaml', 'Procfile', 'requirements.txt']) if (files[(root ? root + '/' : '') + n] != null) contents[n] = files[(root ? root + '/' : '') + n];
    const d = detector.detect(names, { contents });
    const pkg = pj(contents['package.json'] || '') || null;
    const deps = pkg ? { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) } : {};
    const scripts = (pkg && pkg.scripts) || {};
    const u = {
      root: root || '.', name: (pkg && pkg.name) || (root ? root.split('/').pop() : 'app'), framework: d.framework, language: d.language,
      kind: 'server', target: 'hosting', reason: '', files: own.length,
      commands: { install: d.install_command, build: d.build_command, start: d.start_command || (scripts.start ? 'npm start' : null), dev: null },
      output_dir: d.publish_directory ? d.publish_directory.replace(/^\//, '') : null, port: d.port, needs: d.needs, env: [], preview: null,
    };
    // monorepo container / library: workspaces root without its own app, or a package with no runnable scripts
    if (pkg && (pkg.workspaces || names.includes('pnpm-workspace.yaml') || names.includes('turbo.json')) && !scripts.dev && !scripts.start && sorted.some((r) => r !== root && under(root, r + '/x'))) {
      Object.assign(u, { kind: 'monorepo', target: 'none', reason: 'workspace root; its packages are separate units' });
    } else if (pkg && !scripts.dev && !scripts.start && !scripts.build && !scripts.serve && (pkg.main || pkg.exports || pkg.module)) {
      Object.assign(u, { kind: 'library', target: 'none', reason: 'a library package (no dev/start/build script)' });
    } else if (names.some((n) => /^wrangler\.(toml|jsonc?)$/.test(n))) {
      const cfg = names.find((n) => /^wrangler\./.test(n)); const t = files[(root ? root + '/' : '') + cfg] || '';
      const binds = ['d1_databases', 'kv_namespaces', 'r2_buckets', 'durable_objects', 'queues'].filter((b) => t.includes(b));
      Object.assign(u, { kind: 'worker', framework: 'cloudflare-worker', target: 'hosting',
        reason: `a Cloudflare Worker (${cfg})${binds.length ? `; uses ${binds.join(', ')} bindings, which must be mapped to GenofX Database/Storage or run locally with wrangler` : ''}` });
      u.commands.start = 'npx wrangler dev --ip 0.0.0.0 --port 8787'; u.port = 8787;
    } else if (d.build_pack === 'dockerfile' || d.build_pack === 'compose') {
      Object.assign(u, { kind: 'container', target: 'hosting', reason: `has a ${d.manifest}: run the container as-is` });
    } else if (SSR.has(d.framework)) {
      Object.assign(u, { kind: 'ssr', target: 'hosting', reason: `${d.framework} renders on a server` });
    } else if (pkg && SERVER_DEPS.some((x) => deps[x]) && (scripts.start || pkg.main)) {
      Object.assign(u, { kind: 'server', target: 'hosting', reason: `a ${SERVER_DEPS.find((x) => deps[x])} server (long-running process)` });
    } else if (d.is_static || d.build_pack === 'static') {
      Object.assign(u, { kind: 'web', target: 'pages', reason: d.framework === 'static' ? 'plain static files' : `${d.framework} builds to static files` });
    } else if (!pkg && d.language !== 'unknown') {
      Object.assign(u, { kind: 'server', target: 'hosting', reason: `a ${d.language} app` });
    } else if (pkg && (scripts.dev || scripts.start)) {
      Object.assign(u, { kind: 'server', target: 'hosting', reason: 'a Node app with a start script' });
    }
    // preview: how the workspace runs it
    const devScript = ['dev', 'start', 'serve', 'preview'].find((s) => scripts[s]);
    if (u.kind === 'web' && !pkg) u.preview = { mode: 'static', entry: (root ? root + '/' : '') + (names.find((n) => /^index\.html?$/.test(n)) || names.find((n) => /\.html?$/.test(n)) || 'index.html') };
    else if ((u.kind === 'web' || u.kind === 'ssr' || (u.kind === 'server' && u.language === 'node')) && devScript) {
      u.commands.dev = `npm run ${devScript}`;
      u.preview = { mode: 'webcontainer', cwd: root || '.', install: u.commands.install || 'npm install', command: `npm run ${devScript}`, port: DEV_PORT[d.framework] || u.port || 3000 };
    } else u.preview = { mode: 'none', reason: u.language === 'node' ? 'no dev/start script' : `${u.language} cannot run in the browser; preview it with a deploy` };
    if (u.kind === 'worker') u.preview = { mode: 'none', reason: 'the Workers runtime (workerd) cannot run in the browser; preview it with a deploy' };
    if (u.kind === 'container') u.preview = { mode: 'none', reason: 'a container cannot run in the browser; preview it with a deploy' };
    // env the unit reads (to wire services together)
    const envs = new Set();
    for (const p of own) {
      if (!/\.(m?[jt]sx?|vue|svelte|py|go|rb|php|env|example)$/.test(p) && !/\.env/.test(p)) continue;
      const t = files[p] || '';
      for (const m of t.matchAll(/import\.meta\.env\.([A-Z0-9_]+)|process\.env\.([A-Z0-9_]+)|os\.environ(?:\.get)?\(?\[?['"]([A-Z0-9_]+)|os\.Getenv\("([A-Z0-9_]+)"\)|^([A-Z][A-Z0-9_]+)=/gm)) envs.add(m[1] || m[2] || m[3] || m[4] || m[5]);
    }
    u.env = [...envs].filter((e) => !/^(NODE_ENV|MODE|DEV|PROD|SSR|BASE_URL|PORT|HOST)$/.test(e)).slice(0, 40);
    units.push(u);
  }
  for (const d of fnDirs) {
    if (units.some((u) => (u.root === '.' ? '' : u.root) === d && u.kind !== 'web')) continue;
    const handlers = paths.filter((p) => dirOf(p) === d && FN_CONTRACT.test(files[p] || ''));
    units.push({ root: d || '.', name: (d || 'functions').split('/').pop(), framework: 'genofx-functions', language: 'node', kind: 'functions', target: 'functions', reason: `${handlers.length} GenofX function handler(s)`, files: handlers.length, handlers, commands: {}, output_dir: null, port: null, needs: {}, env: [], preview: { mode: 'none', reason: 'functions run in the preview through their deployed URLs' } });
  }
  // 3) links: frontend API env -> the backend unit (only when there is exactly one obvious backend)
  const backends = units.filter((u) => u.target === 'hosting' || u.target === 'functions');
  const links = [];
  for (const f of units.filter((u) => u.kind === 'web' || u.kind === 'ssr')) {
    for (const env of f.env.filter((e) => API_ENV.test(e))) {
      const to = backends.length === 1 ? backends[0] : backends.find((b) => env.toLowerCase().includes(b.name.toLowerCase().replace(/[^a-z0-9]/g, '')));
      links.push({ from: f.root, env, to: to ? to.root : null, note: to ? null : backends.length ? 'several backends: confirm which one' : 'no backend in this project: set it to an external URL' });
    }
  }
  const deployable = units.filter((u) => u.target !== 'none');
  return {
    units, links,
    summary: deployable.length ? deployable.map((u) => `${u.root} (${u.framework}) -> ${u.target}`).join('; ') : 'nothing deployable detected',
  };
}

/** The frontend the preview should open (the first web/ssr unit with a runnable preview, else any static html). */
function previewTarget(files) {
  const a = analyze(files);
  return a.units.find((u) => (u.kind === 'web' || u.kind === 'ssr') && u.preview && u.preview.mode !== 'none')
    || a.units.find((u) => u.preview && u.preview.mode === 'webcontainer')
    || null;
}

module.exports = { analyze, previewTarget };
