/**
 * Framework, build command and output folder from a package.json. The one set of rules: the Pages create form,
 * the server's create route and the GitHub detect endpoint all use it.
 */
function detectFromPackage(pkg) {
  const deps = { ...(pkg?.dependencies || {}), ...(pkg?.devDependencies || {}) };
  let framework = 'unknown';
  let buildCommand = 'npm run build';
  let outputDir = 'dist';
  if (deps['next']) { framework = 'next'; buildCommand = 'npm run build'; outputDir = 'out'; }
  else if (deps['@sveltejs/kit']) { framework = 'sveltekit'; buildCommand = 'npm run build'; outputDir = 'build'; }
  else if (deps['svelte']) { framework = 'svelte'; buildCommand = 'npm run build'; outputDir = 'public'; }
  else if (deps['nuxt'] || deps['nuxt3']) { framework = 'nuxt'; buildCommand = 'npm run generate'; outputDir = '.output/public'; }
  else if (deps['vue']) { framework = 'vue'; buildCommand = 'npm run build'; outputDir = 'dist'; }
  else if (deps['react'] || deps['react-dom']) { framework = 'react'; buildCommand = 'npm run build'; outputDir = 'build'; }
  else if (deps['astro']) { framework = 'astro'; buildCommand = 'npm run build'; outputDir = 'dist'; }
  else if (deps['vite']) { framework = 'vite'; buildCommand = 'npm run build'; outputDir = 'dist'; }
  else if (deps['gatsby']) { framework = 'gatsby'; buildCommand = 'npm run build'; outputDir = 'public'; }
  if (pkg?.scripts?.build && framework === 'react' && deps['vite']) outputDir = 'dist'; // Vite-based React uses dist
  return { framework, buildCommand, outputDir };
}

/** The same for a GitHub repository, read with the user's token. A repo with no package.json is a static site. */
async function detectForRepo(token, owner, repo) {
  const r = await fetch(`https://api.github.com/repos/${owner}/${repo}/contents/package.json`, {
    headers: { Authorization: `Bearer ${token}`, 'User-Agent': 'GenofX', Accept: 'application/vnd.github.v3.raw' },
  });
  if (!r.ok) return { framework: 'static', buildCommand: '', outputDir: '.' };
  return detectFromPackage(await r.json());
}

module.exports = { detectFromPackage, detectForRepo };

// ─── Functions: language and server framework, from the repository ──────────────────────────────
const FUNCTION_FRAMEWORKS = [['hono', 'hono'], ['express', 'express'], ['fastify', 'fastify'], ['@nestjs/core', 'nestjs'], ['koa', 'koa'], ['next', 'next'], ['vite', 'vite']];

/**
 * Language (typescript or javascript) and framework (hono, express, ... or null) of a function repository.
 * Read with the user's token. The framework comes from the dependencies, or from the build command when there is one.
 */
async function detectFunctionRepo(token, owner, repo, rootDir = '') {
  const base = rootDir ? String(rootDir).replace(/^\/+|\/+$/g, '') + '/' : '';
  const get = (p) => fetch(`https://api.github.com/repos/${owner}/${repo}/contents/${base}${p}`, {
    headers: { Authorization: `Bearer ${token}`, 'User-Agent': 'GenofX', Accept: 'application/vnd.github.v3.raw' },
  });
  const [pkgR, tsR, reqR, mainR, appR] = await Promise.all([get('package.json'), get('tsconfig.json'), get('requirements.txt'), get('main.py'), get('app.py')]);
  let pkg = null;
  if (pkgR.ok) { try { pkg = JSON.parse(await pkgR.text()); } catch { pkg = null; } }
  const deps = { ...(pkg?.dependencies || {}), ...(pkg?.devDependencies || {}) };
  // Python: no package.json, and a Python entry or requirements file
  const isPython = !pkgR.ok && (reqR.ok || mainR.ok || appR.ok);
  const language = isPython ? 'python' : (tsR.ok || deps.typescript || deps['ts-node'] || deps.tsx ? 'typescript' : 'javascript');
  const hit = FUNCTION_FRAMEWORKS.find(([dep]) => deps[dep]);
  const buildCmd = String(pkg?.scripts?.build || '');
  const fromBuild = /\bvite\b/.test(buildCmd) ? 'vite' : /\bnext\b/.test(buildCmd) ? 'next' : null;
  return { language, framework: hit ? hit[1] : fromBuild };
}

module.exports.detectFunctionRepo = detectFunctionRepo;

// ─── Repository and branch checks at create (GitHub) ────────────────────────────────────────────
/**
 * The repository must exist, be readable by the account (or be public) and have the branch, before anything is
 * created. Returns { ok: true } or { ok: false, error }. When GitHub cannot be reached we do not block the create.
 */
async function checkGithubRepo(token, owner, repo, branch) {
  const headers = { 'User-Agent': 'GenofX', Accept: 'application/vnd.github+json', ...(token ? { Authorization: `Bearer ${token}` } : {}) };
  let r;
  try { r = await fetch(`https://api.github.com/repos/${owner}/${repo}`, { headers }); } catch { return { ok: true }; }
  if (r.status === 404 || r.status === 403) {
    return { ok: false, error: `The repository ${owner}/${repo} was not found, or your GitHub account cannot read it. Connect the account that has access (Settings → Connections).` };
  }
  if (!r.ok) return { ok: true };
  if (branch) {
    const b = await fetch(`https://api.github.com/repos/${owner}/${repo}/branches/${encodeURIComponent(branch)}`, { headers }).catch(() => null);
    if (b && b.status === 404) return { ok: false, error: `The branch "${branch}" does not exist in ${owner}/${repo}.` };
  }
  return { ok: true };
}

module.exports.checkGithubRepo = checkGithubRepo;

/** The owner's GitHub token (any connected account), or null. */
async function githubTokenFor(db, userId) {
  const r = await db.query(`SELECT access_token FROM github_connections WHERE user_id = $1 AND is_active=true ORDER BY is_default DESC, connected_at DESC LIMIT 1`, [userId]).catch(() => ({ rows: [] }));
  return r.rows[0]?.access_token || null;
}
module.exports.githubTokenFor = githubTokenFor;

// ─── GitLab: the same checks and detection as GitHub ────────────────────────────────────────────
function gitlabPathOf(url) {
  const m = /gitlab\.com\/(.+?)(?:\.git)?\/?$/i.exec(String(url || ''));
  return m ? m[1] : null;
}
async function checkGitlabRepo(token, path, branch) {
  const h = { 'User-Agent': 'GenofX', ...(token ? { Authorization: `Bearer ${token}` } : {}) };
  let r;
  try { r = await fetch(`https://gitlab.com/api/v4/projects/${encodeURIComponent(path)}`, { headers: h }); } catch { return { ok: true }; }
  if ([401, 403, 404].includes(r.status)) {
    return { ok: false, error: `The GitLab project ${path} was not found, or your GitLab account cannot read it. Connect GitLab (Settings → Connections).` };
  }
  if (!r.ok) return { ok: true };
  const project = await r.json();
  if (branch) {
    const b = await fetch(`https://gitlab.com/api/v4/projects/${project.id}/repository/branches/${encodeURIComponent(branch)}`, { headers: h }).catch(() => null);
    if (b && b.status === 404) return { ok: false, error: `The branch "${branch}" does not exist in ${path}.` };
  }
  return { ok: true, project };
}
async function detectForGitlab(token, path, branch) {
  const h = { 'User-Agent': 'GenofX', ...(token ? { Authorization: `Bearer ${token}` } : {}) };
  const r = await fetch(`https://gitlab.com/api/v4/projects/${encodeURIComponent(path)}/repository/files/${encodeURIComponent('package.json')}/raw?ref=${encodeURIComponent(branch || 'HEAD')}`, { headers: h }).catch(() => null);
  if (!r || !r.ok) return { framework: 'static', buildCommand: '', outputDir: '.' };
  try { return detectFromPackage(JSON.parse(await r.text())); } catch { return { framework: 'static', buildCommand: '', outputDir: '.' }; }
}
module.exports.gitlabPathOf = gitlabPathOf;
module.exports.checkGitlabRepo = checkGitlabRepo;
module.exports.detectForGitlab = detectForGitlab;
