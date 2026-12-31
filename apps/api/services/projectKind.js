/**
 * needsBuild(fileTree) — does this project require a build step before it can be served as a static site?
 *
 * "Publish" (publish_site, /pages/publish-from-project) uploads the raw file tree. That is correct for plain
 * HTML/CSS/JS and for CDN-React pages, but a Vite/CRA/Next-style project is SOURCE: JSX, bare `import 'react'`,
 * TypeScript… the browser cannot run it. Uploading it silently produces a site that renders blank.
 * Such projects are built in the user's browser (WebContainer: `npm run build`) and the OUTPUT is published via
 * /pages/publish-built. This detector is the single definition used by every raw-publish path.
 */
'use strict';

const BUNDLER_DEPS = ['vite', 'react-scripts', '@vitejs/plugin-react', 'next', 'nuxt', 'astro', '@sveltejs/kit', 'webpack', 'parcel', '@angular/cli', '@angular/core', 'svelte', 'vue', 'esbuild', 'rollup', 'solid-js', 'gatsby'];

function flat(tree) {
  const out = {};
  (function walk(o, pre) {
    if (!o || typeof o !== 'object') return;
    for (const [k, v] of Object.entries(o)) {
      if (typeof v === 'string') out[pre + k] = v; else if (v && typeof v === 'object') walk(v, pre + k + '/');
    }
  })(tree, '');
  return out;
}

function needsBuild(fileTree) {
  const files = flat(fileTree);
  const names = Object.keys(files);
  if (!names.length) return false;

  // 1) package.json with a build script AND a bundler/framework dependency
  const pkgRaw = files['package.json'];
  if (pkgRaw) {
    try {
      const pkg = JSON.parse(pkgRaw);
      const deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
      if (pkg.scripts && pkg.scripts.build && BUNDLER_DEPS.some((d) => deps[d])) return true;
    } catch { /* malformed package.json: fall through to the other signals */ }
  }

  // 2) the entry HTML loads an un-built module from /src (Vite's convention)
  const html = files['index.html'] || '';
  if (/<script[^>]+type=["']module["'][^>]+src=["']\/?src\/[^"']+\.(jsx|tsx|ts|js)["']/i.test(html)) return true;

  // 3) component/source formats a browser cannot execute, with no CDN transpiler on the page
  const hasSourceOnlyFormat = names.some((n) => /\.(jsx|tsx|vue|svelte)$/i.test(n));
  if (hasSourceOnlyFormat && !/babel(\.min)?\.js|@babel\/standalone|text\/babel/i.test(html)) return true;

  return false;
}

/**
 * Paths that are SERVER-SIDE and must never be uploaded as public static assets. Function source is mirrored into the
 * project file system (functions/<name>.js) so the agent can read/edit it — publishing the tree as-is would expose
 * backend code at https://<slug>.genofx.page/functions/<name>.js.
 */
const isServerSidePath = (p) => /^functions\//.test(String(p || '').replace(/^\/+/, ''));

module.exports = { needsBuild, isServerSidePath, BUNDLER_DEPS };
