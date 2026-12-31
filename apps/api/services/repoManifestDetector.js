/**
 * repoManifestDetector — looks at the FILES a repo (or a Docker build context) contains and decides,
 * with no user input, how to build and run it. The whole point is: the user points us at a repo or an
 * image and we figure out the language, the build method, the commands and the port ourselves.
 *
 * Two layers of signals, strongest first:
 *   1. An explicit deploy manifest the user (or a tool) already wrote — we honour it as-is:
 *        Dockerfile / Containerfile            → build the image from it
 *        docker-compose.yml / compose.yaml     → multi-service (parsed elsewhere for DB/redis)
 *        genofx.toml / genofx.yaml             → our native config
 *        nixpacks.toml                         → explicit nixpacks build
 *        Procfile                              → "web:" process (Heroku-style)
 *        app.json / render.yaml / railway.*    → other PaaS manifests (hints)
 *   2. A language/framework manifest → pick the right build pack + conventional commands + port:
 *        package.json, requirements.txt/pyproject.toml, go.mod, Gemfile, composer.json, Cargo.toml,
 *        pom.xml/build.gradle, *.csproj, deno.json, bun.lockb, elixir mix.exs, static index.html, …
 *
 * `detect(files, opts)` takes a flat list of repo-root file names (and, when available, the text of a
 * few key files so we can read package.json scripts etc) and returns a recommendation. It NEVER
 * throws; an unknown repo falls back to nixpacks auto-detect, which handles most languages itself.
 */

// Default web ports per ecosystem (best guess; the running app's logs can still auto-correct it).
const PORT = { node: 3000, python: 8000, go: 8080, ruby: 3000, php: 8080, rust: 8080, java: 8080, dotnet: 8080, deno: 8000, elixir: 4000, static: 80 };

// Framework → (buildPack, build command hint, publish dir for static output, port).
const NODE_FRAMEWORKS = [
  { dep: 'next', framework: 'next', build: 'npm run build', publish: null, static: false },
  { dep: '@remix-run/node', framework: 'remix', build: 'npm run build', publish: null, static: false },
  { dep: '@remix-run/server-runtime', framework: 'remix', build: 'npm run build', publish: null, static: false },
  { dep: '@sveltejs/kit', framework: 'sveltekit', build: 'npm run build', publish: 'build', static: false },
  { dep: 'nuxt', framework: 'nuxt', build: 'npm run build', publish: '.output/public', static: false },
  { dep: 'astro', framework: 'astro', build: 'npm run build', publish: 'dist', static: false },   // SSR check below
  { dep: 'gatsby', framework: 'gatsby', build: 'npm run build', publish: 'public', static: true },
  { dep: 'vite', framework: 'vite', build: 'npm run build', publish: 'dist', static: true },
  { dep: 'react-scripts', framework: 'cra', build: 'npm run build', publish: 'build', static: true },
  { dep: '@angular/core', framework: 'angular', build: 'npm run build', publish: 'dist', static: true },
  { dep: 'vue', framework: 'vue', build: 'npm run build', publish: 'dist', static: true },
  { dep: 'express', framework: 'express', build: null, publish: null, static: false },
  { dep: 'fastify', framework: 'fastify', build: null, publish: null, static: false },
  { dep: 'nestjs', framework: 'nestjs', build: 'npm run build', publish: null, static: false },
  { dep: '@nestjs/core', framework: 'nestjs', build: 'npm run build', publish: null, static: false },
];

const has = (files, name) => files.some(f => f.toLowerCase() === name.toLowerCase());
const hasGlob = (files, re) => files.some(f => re.test(f));

/** Best-effort JSON parse. */
function pj(text) { try { return JSON.parse(text); } catch { return null; } }

/**
 * @param {string[]} files   repo-root (or Docker build context) file names
 * @param {{ contents?: Record<string,string>, source?: 'repo'|'docker' }} opts
 *        contents: optional { 'package.json': '...', 'Procfile': '...' } so we can read scripts/commands
 * @returns {{
 *   source_type:'docker'|'git', build_pack:'dockerfile'|'compose'|'nixpacks'|'static',
 *   framework:string, language:string, is_static:boolean, port:number|null,
 *   install_command:string|null, build_command:string|null, start_command:string|null, publish_directory:string|null,
 *   manifest:string|null, needs:{database:boolean, redis:boolean}, confidence:'explicit'|'framework'|'fallback',
 *   notes:string[]
 * }}
 */
function detect(files = [], opts = {}) {
  const contents = opts.contents || {};
  const notes = [];
  const base = {
    source_type: 'git', build_pack: 'nixpacks', framework: 'unknown', language: 'unknown', is_static: false,
    port: null, install_command: null, build_command: null, start_command: null, publish_directory: null,
    manifest: null, needs: { database: false, redis: false }, provides: { database: false, redis: false }, confidence: 'fallback', notes,
  };

  // ── 1. Explicit deploy manifests (honour exactly) ───────────────────────────────────────────
  if (has(files, 'Dockerfile') || has(files, 'Containerfile') || hasGlob(files, /\.dockerfile$/i)) {
    notes.push('Found a Dockerfile — building the image from it.');
    const r = { ...base, build_pack: 'dockerfile', framework: 'docker', language: 'docker', manifest: 'Dockerfile', confidence: 'explicit' };
    const df = contents['Dockerfile'] || contents['Containerfile'] || '';
    const exposed = (df.match(/^\s*EXPOSE\s+(\d+)/im) || [])[1];
    if (exposed) r.port = parseInt(exposed, 10);
    sniffNeeds(df, r);
    return r;
  }
  if (has(files, 'docker-compose.yml') || has(files, 'docker-compose.yaml') || has(files, 'compose.yml') || has(files, 'compose.yaml')) {
    notes.push('Found docker-compose — treating as a multi-service app (database/redis auto-provisioned when declared).');
    const r = { ...base, build_pack: 'compose', framework: 'compose', language: 'docker', manifest: 'docker-compose.yml', confidence: 'explicit' };
    const yml = contents['docker-compose.yml'] || contents['docker-compose.yaml'] || contents['compose.yml'] || contents['compose.yaml'] || '';
    sniffNeeds(yml, r);
    parseComposeProvides(yml, r);
    // If the compose DECLARES its own datastore, the app is self-contained for it — don't flag a
    // "needs" that would prompt the user to add one we'll also bring up.
    if (r.provides.database) { r.needs.database = false; notes.push('compose declares its own database service — no managed database needed.'); }
    if (r.provides.redis) { r.needs.redis = false; notes.push('compose declares its own redis service.'); }
    return r;
  }
  if (has(files, 'genofx.toml') || has(files, 'genofx.yaml') || has(files, 'genofx.yml')) {
    notes.push('Found a genofx config — using your declared build settings.');
    return { ...base, framework: 'genofx', manifest: 'genofx.toml', confidence: 'explicit' };
  }
  if (has(files, 'nixpacks.toml')) {
    notes.push('Found nixpacks.toml — using your nixpacks build.');
    return { ...base, build_pack: 'nixpacks', manifest: 'nixpacks.toml', confidence: 'explicit' };
  }

  // ── 2. Language / framework manifests ───────────────────────────────────────────────────────
  let r = null;
  if (has(files, 'package.json')) r = detectNode(files, contents, base, notes);
  else if (has(files, 'deno.json') || has(files, 'deno.jsonc')) r = fw(base, 'deno', 'deno', { start: 'deno task start' }, notes, 'deno.json');
  else if (has(files, 'requirements.txt') || has(files, 'pyproject.toml') || has(files, 'Pipfile') || has(files, 'manage.py') || has(files, 'setup.py')) r = detectPython(files, contents, base, notes);
  else if (has(files, 'go.mod')) r = fw(base, 'go', 'go', {}, notes, 'go.mod');
  else if (has(files, 'Gemfile')) r = detectRuby(files, contents, base, notes);
  else if (has(files, 'composer.json')) r = fw(base, 'php', 'php', {}, notes, 'composer.json', has(files, 'artisan') ? 'laravel' : 'php');
  else if (has(files, 'Cargo.toml')) r = fw(base, 'rust', 'rust', {}, notes, 'Cargo.toml');
  else if (has(files, 'pom.xml') || has(files, 'build.gradle') || has(files, 'build.gradle.kts')) r = fw(base, 'java', 'java', {}, notes, has(files, 'pom.xml') ? 'pom.xml' : 'build.gradle');
  else if (hasGlob(files, /\.csproj$/i) || hasGlob(files, /\.sln$/i) || hasGlob(files, /\.fsproj$/i)) r = fw(base, 'dotnet', 'dotnet', {}, notes, '.csproj');
  else if (has(files, 'mix.exs')) r = fw(base, 'elixir', 'elixir', {}, notes, 'mix.exs', 'phoenix');
  else if (has(files, 'Procfile')) r = detectProcfile(files, contents, base, notes);
  else if (has(files, 'index.html') || hasGlob(files, /\.html?$/i)) r = staticSite(base, notes, 'index.html');

  if (r) {
    // Wrangler Worker repos deploy on the Workers platform (workerd), not on a container host.
    // We can still try nixpacks for the serve side of a fullstack Wrangler app, but flag it.
    if (r.framework === 'node' && has(files, 'wrangler.toml') && !has(files, 'server.js') && !has(files, 'app.js')) {
      notes.push('Found wrangler.toml — this may be a Cloudflare Workers repo. It runs on the Workers platform (workerd), not on a standard server. nixpacks/docker builds will likely fail unless the repo also has a traditional server entry point.');
      r.framework = 'cloudflare-worker'; r.confidence = 'explicit';
    }
    // Astro default is STATIC (outputs dist/ with HTML). It becomes a server only when an SSR adapter is configured.
    if (r.framework === 'astro') {
      const pkg2 = (() => { try { return JSON.parse(contents['package.json'] || '{}'); } catch { return {}; } })();
      const deps2 = { ...(pkg2.dependencies || {}), ...(pkg2.devDependencies || {}) };
      const sscripts2 = pkg2.scripts || {};
      const isSSR = deps2['@astrojs/node'] || deps2['@astrojs/deno'] || sscripts2['start'];
      if (!isSSR) { r.is_static = true; r.build_pack = 'static'; r.publish_directory = '/dist'; r.port = PORT.static; }
      const pkg = JSON.parse(contents['package.json'] || '{}') || {};
      const deps = { ...pkg.dependencies, ...pkg.devDependencies };
      const sscripts = pkg.scripts || {};
    }
    r.port = r.port || PORT[r.language] || null; return r;
  }

  // ── 3. Fallback: let nixpacks auto-detect (it supports most languages) ──────────────────────
  notes.push('No recognised manifest — using automatic build (nixpacks) detection on the build host.');
  return base;
}

function fw(base, language, _pack, over, notes, manifest, framework) {
  notes.push(`Detected ${language}${framework ? ` (${framework})` : ''} via ${manifest}.`);
  return { ...base, build_pack: 'nixpacks', language, framework: framework || language, confidence: 'framework', manifest, port: PORT[language] || null, ...over };
}

function staticSite(base, notes, manifest) {
  notes.push('Looks like a static site — serving the built/HTML output directly.');
  return { ...base, build_pack: 'static', framework: 'static', language: 'static', is_static: true, publish_directory: '/', port: PORT.static, confidence: 'framework', manifest };
}

function detectNode(files, contents, base, notes) {
  const pkg = pj(contents['package.json'] || '') || {};
  const deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
  const scripts = pkg.scripts || {};
  const hit = NODE_FRAMEWORKS.find(f => deps[f.dep]);
  const r = { ...base, language: 'node', confidence: 'framework', manifest: 'package.json' };
  r.install_command = has(files, 'pnpm-lock.yaml') ? 'pnpm install' : has(files, 'yarn.lock') ? 'yarn install' : has(files, 'bun.lockb') ? 'bun install' : 'npm install';
  if (hit) {
    r.framework = hit.framework;
    r.build_command = (hit.build && scripts.build) ? hit.build.replace('npm run', r.install_command.split(' ')[0] === 'npm' ? 'npm run' : r.install_command.split(' ')[0] + ' run') : (scripts.build ? r.install_command.split(' ')[0] + ' run build' : null);
    if (hit.static) { r.build_pack = 'static'; r.is_static = true; r.publish_directory = hit.publish ? `/${hit.publish}` : '/dist'; r.port = PORT.static; }
    else { r.build_pack = 'nixpacks'; r.start_command = scripts.start ? null /* nixpacks runs "start" */ : (pkg.main ? `node ${pkg.main}` : null); r.port = PORT.node; }
    notes.push(`Detected a ${hit.framework} app (package.json).`);
  } else {
    r.build_pack = 'nixpacks'; r.framework = 'node'; r.port = PORT.node;
    if (scripts.build) r.build_command = null; // nixpacks runs build+start from package.json
    notes.push('Detected a Node.js app (package.json).');
  }
  return r;
}

function detectPython(files, contents, base, notes) {
  const r = { ...base, language: 'python', build_pack: 'nixpacks', confidence: 'framework', port: PORT.python };
  r.install_command = has(files, 'pyproject.toml') ? 'pip install .' : 'pip install -r requirements.txt';
  const reqs = (contents['requirements.txt'] || '') + ' ' + (contents['pyproject.toml'] || '') + ' ' + (contents['Pipfile'] || '');
  if (has(files, 'manage.py') || /django/i.test(reqs)) { r.framework = 'django'; r.start_command = 'gunicorn ${APP_MODULE:-app}.wsgi'; r.manifest = 'manage.py'; notes.push('Detected a Django app.'); }
  else if (/fastapi|uvicorn/i.test(reqs)) { r.framework = 'fastapi'; r.start_command = 'uvicorn main:app --host 0.0.0.0 --port $PORT'; r.manifest = 'requirements.txt'; notes.push('Detected a FastAPI app.'); }
  else if (/flask/i.test(reqs)) { r.framework = 'flask'; r.start_command = 'gunicorn app:app --bind 0.0.0.0:$PORT'; r.manifest = 'requirements.txt'; notes.push('Detected a Flask app.'); }
  else { r.framework = 'python'; r.manifest = has(files, 'pyproject.toml') ? 'pyproject.toml' : 'requirements.txt'; notes.push('Detected a Python app.'); }
  sniffNeeds(reqs, r);
  return r;
}

function detectRuby(files, contents, base, notes) {
  const r = { ...base, language: 'ruby', build_pack: 'nixpacks', confidence: 'framework', port: PORT.ruby, install_command: 'bundle install', manifest: 'Gemfile' };
  const g = contents['Gemfile'] || '';
  if (/rails/i.test(g) || has(files, 'config.ru')) { r.framework = 'rails'; r.start_command = 'bundle exec rails server -b 0.0.0.0'; notes.push('Detected a Ruby on Rails app.'); }
  else { r.framework = 'ruby'; notes.push('Detected a Ruby app.'); }
  sniffNeeds(g, r);
  return r;
}

function detectProcfile(files, contents, base, notes) {
  const r = { ...base, build_pack: 'nixpacks', framework: 'procfile', language: 'procfile', confidence: 'framework', manifest: 'Procfile' };
  const web = (contents['Procfile'] || '').split('\n').map(l => l.trim()).find(l => /^web:/i.test(l));
  if (web) { r.start_command = web.replace(/^web:\s*/i, ''); notes.push('Using the Procfile "web:" process as the start command.'); }
  return r;
}

/** Scan any config/dependency text for signs the app needs a database / redis, so we can offer to add one. */
function sniffNeeds(text, r) {
  const t = String(text || '').toLowerCase();
  if (/postgres|postgresql|psycopg|pg\b|prisma|sequelize|typeorm|mysql|mariadb|mongodb|mongoose|pymongo|activerecord|database_url|db_url/.test(t)) r.needs.database = true;
  if (/\bredis\b|ioredis|redis_url/.test(t)) r.needs.redis = true;
}

/**
 * Parse a docker-compose file's services to find data-stores the app DECLARES itself (so it brings its
 * own DB/redis and must NOT be prompted to add one). Returns which stores are declared as services.
 * Lightweight line-scan (no YAML dep): under `services:`, a service whose `image:` is a known
 * datastore image (postgres, mysql, mariadb, mongo, redis, …) counts as "provided".
 */
const DB_IMAGES = /^(?:postgres|postgis\/postgis|bitnami\/postgresql|mysql|mariadb|bitnami\/mysql|mongo|bitnami\/mongodb|cockroachdb\/cockroach|supabase\/postgres)\b/i;
const REDIS_IMAGES = /^(?:redis|bitnami\/redis|valkey\/valkey|redis\/redis-stack|eqalpha\/keydb)\b/i;
function parseComposeProvides(yml, r) {
  const lines = String(yml || '').split('\n');
  let inServices = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const topKey = /^([a-z0-9_-]+):\s*$/i.exec(line);
    if (topKey) inServices = topKey[1].toLowerCase() === 'services';
    if (!inServices) continue;
    // an `image:` line anywhere inside services — check if it's a datastore image
    const img = /^\s+image:\s*["']?([^"'\s]+)/i.exec(line);
    if (img) {
      const name = img[1].replace(/^docker\.io\//, '').replace(/^library\//, '');
      if (DB_IMAGES.test(name)) r.provides.database = true;
      if (REDIS_IMAGES.test(name)) r.provides.redis = true;
    }
  }
  return r;
}

module.exports = { detect, PORT, NODE_FRAMEWORKS, parseComposeProvides };

/**
 * Hosting support matrix: what can be deployed through POST /api/hosting/apps.
 * Based on what Nixpacks auto-detects + our explicit handlers.
 */
module.exports.SUPPORTED = {
  builds: ['Dockerfile', 'docker-compose.yml', 'nixpacks.toml', 'genofx.toml'],
  nodejs: ['Next.js', 'Remix', 'SvelteKit SSR', 'Nuxt.js', 'Astro SSR', 'NestJS', 'Express', 'Fastify', 'Koa', 'Hapi', 'generic Node'],
  static: ['Vite SPA', 'Gatsby', 'Create React App', 'Astro (static)', 'static HTML/CSS/JS'],
  python: ['FastAPI', 'Flask', 'Django', 'generic Python'],
  other: ['Go', 'Rust', 'Ruby on Rails', 'Laravel/PHP', 'Elixir/Phoenix', 'Deno'],
  docker: ['any Docker image (host_docker)', 'Docker Compose (multi-service)'],
  not_supported: ['Cloudflare Workers (workerd runtime)', 'Edge functions only (no server)', 'WebAssembly-only packages'],
};
