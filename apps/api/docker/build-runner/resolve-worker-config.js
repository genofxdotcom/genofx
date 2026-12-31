// resolve-worker-config.js — runs inside the build runner.
// The entry a project's own scripts name: `wrangler deploy --minify src/index.ts` (or `dev`) passes the file to wrangler.
// Used when the config has no main and the project has no other entry. Only a file that exists is returned.
if (process.argv[2] === '--entry') { process.stdout.write(entryFromScripts(process.cwd()) || ''); process.exit(0); }
function entryFromScripts(dir) {
  try {
    const pkg = JSON.parse(require('fs').readFileSync(require('path').join(dir, 'package.json'), 'utf8'));
    const scripts = pkg.scripts || {};
    for (const k of ['deploy', 'dev', 'start']) {
      const tokens = String(scripts[k] || '').split(/\s+/);
      for (const t of tokens) {
        if (/\.(ts|mts|js|mjs|cjs)$/.test(t) && require('fs').existsSync(require('path').join(dir, t))) return t;
      }
    }
    if (pkg.main && require('fs').existsSync(require('path').join(dir, pkg.main))) return pkg.main;
    if (pkg.module && require('fs').existsSync(require('path').join(dir, pkg.module))) return pkg.module;
  } catch { /* no package.json */ }
  return null;
}
// Reads wrangler.toml | wrangler.jsonc | wrangler.json from the cwd and prints the
// resolved Worker config as JSON. Unsupported entry points fail loudly (never guess).
const fs = require('fs');
const path = require('path');
const { parseWranglerToml } = require('./wranglerParser');

function stripJsonc(src) {
  // remove // and /* */ comments outside strings, then trailing commas
  let out = '', q = null;
  for (let i = 0; i < src.length; i++) {
    const c = src[i], n = src[i + 1];
    if (q) { out += c; if (c === '\\') { out += n; i++; continue; } if (c === q) q = null; continue; }
    if (c === '"') { q = c; out += c; continue; }
    if (c === '/' && n === '/') { while (i < src.length && src[i] !== '\n') i++; out += '\n'; continue; }
    if (c === '/' && n === '*') { i += 2; while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) i++; i++; continue; }
    out += c;
  }
  return JSON.parse(out.replace(/,(\s*[}\]])/g, '$1'));
}

function load(dir) {
  const toml = path.join(dir, 'wrangler.toml');
  const jsonc = ['wrangler.jsonc', 'wrangler.json'].map(f => path.join(dir, f)).find(f => fs.existsSync(f));
  if (fs.existsSync(toml)) return { source: 'wrangler.toml', cfg: parseWranglerToml(fs.readFileSync(toml, 'utf8')) };
  if (jsonc) return { source: path.basename(jsonc), cfg: stripJsonc(fs.readFileSync(jsonc, 'utf8')) };
  return null;
}

// argv[2] = directory holding the config (default: project root). Paths in the output stay relative to the project root,
// so a config emitted by the build (dist/<name>/wrangler.json) resolves its assets and main correctly.
const root = process.cwd();
const configDir = process.argv[2] ? require('path').resolve(root, process.argv[2]) : root;
const found = load(configDir);
if (!found) { console.error('no wrangler.toml / wrangler.jsonc / wrangler.json at the project root'); process.exit(3); }
const rel = (p) => path.relative(root, path.resolve(configDir, p)).split(path.sep).join('/');
const c = found.cfg;
const assets = c.assets || {};
const out = {
  source: found.source,
  name: c.name || null,
  main: c.main ? rel(c.main) : null,
  compatibility_date: c.compatibility_date || null,
  compatibility_flags: c.compatibility_flags || [],
  build_command: (c.build && c.build.command) || null,
  assets: assets.directory ? {
    directory: rel(String(assets.directory)),
    binding: assets.binding || 'ASSETS',
    not_found_handling: assets.not_found_handling || 'none',
    run_worker_first: assets.run_worker_first || false,
  } : null,
  bindings: {
    d1: c.d1_databases || [], kv: c.kv_namespaces || [], r2: c.r2_buckets || [],
    secrets: (c.secrets_store_secrets || []).map(x => ({ binding: x.binding, secret_name: x.secret_name, store_id: x.store_id || null })),
    queues: (c.queues && c.queues.producers) || [], services: c.services || [],
    vars: c.vars || {}, crons: (c.triggers && c.triggers.crons) || [],
  },
};
// a Pages project (GENOFX_PAGES=1) has no main entry: it is a static site with bindings, not a Worker
out.pages_build_output_dir = c.pages_build_output_dir || null;
// no main: the project's own deploy/dev script names the entry file (wrangler takes it as an argument)
if (!out.main && !process.env.GENOFX_PAGES) out.main = entryFromScripts(process.cwd());
if (!out.main && !process.env.GENOFX_PAGES) { console.error('wrangler config has no "main" entry'); process.exit(4); }
process.stdout.write(JSON.stringify(out));
