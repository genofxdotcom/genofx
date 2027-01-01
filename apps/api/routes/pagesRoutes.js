const buildLimit = require('../middleware/buildRateLimit');
const { lockCreates } = require('../middleware/createLock');
const { sendError } = require('../utils/sendError');
/**
 * GenofX Pages — Static web deployment
 * 
 * POST   /api/pages/sites           — Create a site
 * GET    /api/pages/sites           — List sites
 * GET    /api/pages/sites/:id       — Get site detail
 * PATCH  /api/pages/sites/:id       — Update site config
 * DELETE /api/pages/sites/:id       — Delete site
 * POST   /api/pages/sites/:id/deploy — Trigger deployment
 * GET    /api/pages/sites/:id/deployments — List deployments
 */

const express = require('express');
const router = express.Router();


// an id that is not a UUID is not one of ours: 404, never a database error with the SQL text
router.param('id', (req, res, next, id) => (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id) ? next() : res.status(404).json({ error: 'Not found' })));

const { requireAuth } = require('../middleware/auth');
const db = require('../config/db');
require('../services/deployInfo').ensure();
const meter = require('../services/meterService');
const { log } = require('../utils/logger');

/**
 * GET /api/pages/resolve?slug=xxx — Public endpoint for pages-router Worker
 * Returns site userId for R2 path construction. No auth required (Worker calls this).
 */
/** The app's backend function of a builder project: the "api" router (or the only function). */
function projectApiFunctionId(resources) {
  const fns = (Array.isArray(resources) ? resources : []).filter((r) => r && r.type === 'function' && r.id);
  const api = fns.find((f) => f.slug === 'api' || /^api-p[0-9a-f]{8}$/.test(String(f.slug || '')) || f.name === 'api');
  return api ? String(api.id) : fns.length === 1 ? String(fns[0].id) : null;
}
/** Only an existing, active function of the SAME user may answer on a site's /api (never another account's). */
async function activeFunction(id, userId) {
  if (!id) return null;
  const r = await db.query(`SELECT id FROM user_functions WHERE id::text=$1 AND user_id=$2 AND status='active'`, [String(id), String(userId)]).catch(() => ({ rows: [] }));
  return r.rows[0] ? String(r.rows[0].id) : null;
}

router.get('/resolve', async (req, res) => {
  const slug = req.query.slug;
  if (!slug) return res.status(400).json({ error: 'slug required' });
  try {
    // 0. Preview labels: preview-{slug}-{hash8} → a specific deployment (pre-activate previews).
    if (/^preview-/.test(String(slug))) {
      const d = await db.query(
        `SELECT d.id, d.status, s.user_id::text AS user_id, s.slug AS site_slug, s.api_function_id, s.current_deployment_id
           FROM site_deployments d JOIN user_sites s ON s.id = d.site_id
          WHERE d.preview_slug=$1 LIMIT 1`, [slug]
      ).catch(() => ({ rows: [] }));
      if (d.rows[0]) {
        const row = d.rows[0];
        return res.json({ site: { user_id: row.user_id, slug: row.site_slug, preview_of: row.site_slug,
          deployment_id: row.id, custom_domain: null, api_function_id: await activeFunction(row.api_function_id, row.user_id) } });
      }
      return res.json({ site: null });
    }

    // 1. Published/connected sites live in user_sites.
    const r = await db.query(
      `SELECT user_id::text AS user_id, slug, custom_domain, api_function_id, current_deployment_id, framework FROM user_sites WHERE slug=$1 AND (status IN ('live','active','building') OR current_deployment_id IS NOT NULL) LIMIT 1`,
      [slug]
    ).catch(async (e) => {
      if (e.code === '42703') { await db.query(`ALTER TABLE user_sites ADD COLUMN IF NOT EXISTS current_deployment_id TEXT`);
        return await db.query(`SELECT user_id::text AS user_id, slug, custom_domain, api_function_id, current_deployment_id, framework FROM user_sites WHERE slug=$1 AND (status IN ('live','active','building') OR current_deployment_id IS NOT NULL) LIMIT 1`, [slug]); }
      throw e;
    });
    if (r.rows[0]) {
      // explicitly linked function, else (an AI project published here) that project's api function
      let fid = r.rows[0].api_function_id;
      if (!fid) {
        const pr = await db.query(`SELECT resources FROM ai_projects WHERE (publish_slug=$1 OR preview_slug=$1) AND user_id::text=$2 AND COALESCE(status,'active')<>'deleted' LIMIT 1`, [slug, r.rows[0].user_id]).catch(() => ({ rows: [] }));
        if (pr.rows[0]) fid = projectApiFunctionId(pr.rows[0].resources);
      }
      // spa: a missing client route falls back to index.html. Static sites and static generators answer 404 instead.
      const STATIC_ONLY = ['static', 'hugo', 'jekyll', 'eleventy', 'astro', 'gatsby'];
      const spa = !STATIC_ONLY.includes(String(r.rows[0].framework || '').toLowerCase());
      const { framework: _fw, ...siteRow } = r.rows[0];
      return res.json({ site: { ...siteRow, spa, api_function_id: await activeFunction(fid, r.rows[0].user_id) } });
    }

    // 2. AI-builder previews/publishes live in ai_projects (preview_slug / publish_slug).
    //    Without this the pages-router Worker 404s every preview--xxx.genofx.page URL,
    //    so deployed previews render "Site not found" (the "raw / no CSS" symptom).
    const p = await db.query(
      `SELECT user_id::text AS user_id, $1::text AS slug, resources FROM ai_projects
       WHERE preview_slug=$1 OR publish_slug=$1 LIMIT 1`,
      [slug]
    );
    if (p.rows[0]) return res.json({ site: { user_id: p.rows[0].user_id, slug, custom_domain: null, api_function_id: await activeFunction(projectApiFunctionId(p.rows[0].resources), p.rows[0].user_id) } });

    return res.json({ site: null });
  } catch (e) {
    res.json({ site: null });
  }
});

// List sites
router.get('/sites', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  try {
    const r = await db.query(
      `SELECT id, name, slug, custom_domain, framework, icon_data, status, storage_bytes, file_count, deploy_url, last_deployed_at, created_at
       FROM user_sites WHERE user_id=$1 ORDER BY updated_at DESC`,
      [userId]
    );
    res.json({ sites: r.rows });
  } catch (e) {
    sendError(res, e, 'pages');
  }
});

// Create site
router.post('/sites', requireAuth, lockCreates, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  let { name, slug: slugIn, branch, buildCommand, installCommand, outputDir, framework, envVars, rootDir } = req.body;
  // No framework sent (an API caller, or the CLI): read the repo's package.json, as the form does
  if (framework === 'auto') framework = null;
  if (!framework && req.body.gitUrl) {
    const gh = String(req.body.gitUrl).match(/github\.com[/:]([^/]+)\/([^/]+?)(?:\.git)?\/?$/i);
    const conn = gh ? await db.query(`SELECT access_token FROM github_connections WHERE user_id=$1 AND is_active=true ORDER BY is_default DESC, connected_at DESC LIMIT 1`, [req.user.sub || req.user.id]).catch(() => ({ rows: [] })) : null;
    if (gh && conn?.rows[0]) {
      try {
        const d = await require('../services/frameworkDetect').detectForRepo(conn.rows[0].access_token, gh[1], gh[2]);
        framework = d.framework; buildCommand = buildCommand || d.buildCommand; outputDir = outputDir || d.outputDir;
      } catch { /* detection is a convenience: the site is still created */ }
    }
  }
  const gitUrl = req.body.gitUrl || req.body.git_url || req.body.gitRepo; // accept all shapes
  // the slug is derived from the name when not given (the CLI and the agent send only a name)
  const slug = slugIn || String(name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50);
  if (!name || !slug) return res.status(400).json({ error: 'name is required' });
  if (String(name).length > 100 || slug.length > 50) return res.status(400).json({ error: 'The name can be 100 characters at most, the subdomain 50.' });
  // the repository and the branch must exist before anything is created (a bad repo used to be saved and fail later)
  if (gitUrl && /github\.com/i.test(gitUrl)) {
    const gh = String(gitUrl).match(/github\.com[/:]([^/]+)\/([^/]+?)(?:\.git)?\/?$/i);
    if (gh) {
      const fd = require('../services/frameworkDetect');
      const chk = await fd.checkGithubRepo(await fd.githubTokenFor(db, req.user.sub || req.user.id), gh[1], gh[2], branch && branch !== 'main' ? branch : (req.body.branch || null));
      if (!chk.ok) return res.status(422).json({ error: chk.error });
    }
  }

  if (gitUrl && /gitlab\.com/i.test(gitUrl)) {
    const fd = require('../services/frameworkDetect');
    const glPath = fd.gitlabPathOf(gitUrl);
    if (glPath) {
      const token = await require('../services/unifiedBuild').tokenFor(req.user.sub || req.user.id, 'gitlab').catch(() => '');
      const chk = await fd.checkGitlabRepo(token || null, glPath, branch || null);
      if (!chk.ok) return res.status(422).json({ error: chk.error });
      if (!framework) { const d = await fd.detectForGitlab(token || null, glPath, branch || 'main'); framework = d.framework; buildCommand = buildCommand || d.buildCommand; outputDir = outputDir || d.outputDir; }
    }
  }

  // Check item limit (credit-only, no subscriptions)
  const itemLimit = require('../services/itemLimitService');
  try { await itemLimit.gate(userId, 'pages'); } catch (e) {
    if (e.code === 'ITEM_LIMIT_REACHED') {
      return res.status(403).json({
        error: e.message,
        code: e.code,
        limitInfo: e.limitInfo,
        unlock_url: '/api/billing/unlock-item',
      });
    }
    throw e;
  }

  try {
    const deployUrl = `https://${slug}.genofx.page`;
    const r = await db.query(
      `INSERT INTO user_sites (user_id, name, slug, git_url, branch, build_command, install_command, output_dir, framework, env_vars, deploy_url, root_dir)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *`,
      [userId, name, slug, gitUrl || null, branch || 'main', buildCommand || null,
       installCommand || null /* runner default: npm ci || npm install (works with or without a lockfile) */, outputDir || 'dist', framework || null, JSON.stringify(envVars || {}), deployUrl, rootDir || null]
    );
    // a repository-root output publishes every file of the repository: say so, once, at create
    const warnings = gitUrl && (!outputDir || outputDir === '.') ? ['The output folder is the repository root, so every file in the repository is published, including its source code. Set the output folder to your build folder (for example dist) if that is not what you want.'] : [];
    res.status(201).json({ site: r.rows[0], warnings });
  } catch (e) {
    if (e.code === '23505') return res.status(409).json({ error: 'A site with this slug already exists' });
    sendError(res, e, 'pages');
  }
});

// Subdomain check for the create form: runs when the user clicks Deploy, not as they type.
// Same rule as the create route: lowercase letters, numbers and hyphens; 3 to 50 characters; no reserved names.
const RESERVED_SUBDOMAINS = new Set(['www', 'api', 'app', 'admin', 'dash', 'dashboard', 'static', 'assets', 'cdn', 'mail', 'docs', 'status', 'blog', 'support', 'genofx']);
router.get('/sites/check-slug', requireAuth, async (req, res) => {
  const slug = String(req.query.slug || '').toLowerCase();
  if (!/^[a-z0-9](?:[a-z0-9-]{1,48}[a-z0-9])$/.test(slug)) {
    return res.json({ available: false, reason: 'Use 3 to 50 letters, numbers or hyphens. Start and end with a letter or a number.' });
  }
  if (RESERVED_SUBDOMAINS.has(slug)) return res.json({ available: false, reason: 'That name is reserved. Pick another.' });
  const taken = await db.query('SELECT 1 FROM user_sites WHERE slug = $1 LIMIT 1', [slug]);
  // the same answer whoever owns it: we never say whose site it is
  if (taken.rows[0]) return res.json({ available: false, reason: 'That subdomain is taken. Pick another.' });
  res.json({ available: true, url: `https://${slug}.genofx.page` });
});

// Get site detail
router.get('/sites/:id', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  try {
    const r = await db.query(`SELECT * FROM user_sites WHERE id=$1 AND user_id=$2`, [req.params.id, userId]);
    if (!r.rows[0]) return res.status(404).json({ error: 'Site not found' });
    res.json({ site: r.rows[0] });
  } catch (e) {
    sendError(res, e, 'pages');
  }
});

// Update site
router.patch('/sites/:id', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  const { name, gitUrl, branch, buildCommand, installCommand, outputDir, framework, envVars, customDomain, rootDir } = req.body;
  try {
    const r = await db.query(
      `UPDATE user_sites SET
        name=COALESCE($3,name), git_url=COALESCE($4,git_url), branch=COALESCE($5,branch),
        build_command=COALESCE($6,build_command), install_command=COALESCE($7,install_command),
        output_dir=COALESCE($8,output_dir), framework=COALESCE($9,framework),
        env_vars=COALESCE($10,env_vars), custom_domain=COALESCE($11,custom_domain),
        root_dir=COALESCE($12,root_dir), updated_at=NOW()
       WHERE id=$1 AND user_id=$2 RETURNING *`,
      [req.params.id, userId, name, gitUrl, branch, buildCommand, installCommand, outputDir, framework, envVars ? JSON.stringify(envVars) : null, customDomain, rootDir === undefined ? null : String(rootDir || '').replace(/^\/+|\/+$/g, '')]
    );
    if (!r.rows[0]) return res.status(404).json({ error: 'Site not found' });
    res.json({ site: r.rows[0] });
  } catch (e) {
    sendError(res, e, 'pages');
  }
});

// Delete site
router.delete('/sites/:id', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  try {
    const r = await db.query(`DELETE FROM user_sites WHERE id=$1 AND user_id=$2 RETURNING id, slug`, [req.params.id, userId]);
    if (!r.rows[0]) return res.status(404).json({ error: 'Site not found' });
    // Delete the site's R2 files so storage doesn't leak (best-effort).
    try {
      const pagesService = require('../services/pagesService');
      await pagesService.deleteSiteFiles(userId, r.rows[0].slug);
    } catch (e) { log.warn('[Pages] R2 cleanup on delete failed', { slug: r.rows[0].slug, error: e.message }); }
    res.json({ deleted: true, slug: r.rows[0].slug });
  } catch (e) {
    sendError(res, e, 'pages');
  }
});

// Trigger deployment
router.post('/sites/:id/deploy', requireAuth, buildLimit, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  try {
    const check = await meter.checkLimit(userId, 'build_minutes', 1);
    if (!check.allowed) return res.status(402).json({ error: 'You have used the free build minutes and have no credits. Add credits to keep deploying.', code: 'free_limit_no_credits', usage: check });

    const site = await db.query(`SELECT * FROM user_sites WHERE id=$1 AND user_id=$2`, [req.params.id, userId]);
    if (!site.rows[0]) return res.status(404).json({ error: 'Site not found' });
    const s = site.rows[0];

    // Git-linked site (GitHub or GitLab) -> OUR build service: an ephemeral Fargate Spot task clones, installs, builds
    // and uploads the output; the callback puts it live. Logs: GET /api/build/builds/:buildId. Minutes are billed
    // from the real build duration. (Was: a workflow committed into the user's GitHub repo, GitHub only, logs on GitHub.)
    if (s.build_source === 'ci') {
      // CI mode: GitHub Actions builds this site (the workflow posts the zip back). The platform builder stays idle.
      return res.json({ deployment: { id: null, status: 'ci', message: `This site builds in your GitHub Actions. Push to ${s.branch || 'main'} (or re-run the workflow in GitHub) to deploy.` } });
    }
    if (s.git_url && /(github|gitlab)\.com/.test(s.git_url)) {
      try {
        const out = await require('../services/unifiedBuild').startSiteBuild(userId, s);
        log.info('[Pages] build started', { siteId: s.id, buildId: out.build.buildId, capacity: out.build.capacity });
        return res.json({ deployment: { id: out.deployment.id, status: 'building', build_id: out.build.buildId, logs_url: `/api/build/builds/${out.build.buildId}`,
          message: 'Building on GenofX… the site goes live automatically when the build finishes.' } });
      } catch (e) {
        log.error('[Pages] build start failed', { siteId: s.id, error: e.message });
        return res.status(e.status || 500).json({ error: e.message });
      }
    }
    const deployId = require('uuid').v4();
    await db.query(`INSERT INTO site_deployments (id, site_id, user_id, status) VALUES ($1,$2,$3,'queued')`, [deployId, req.params.id, userId]);
    {
      // No git repo → direct file upload (AI builder / drag-drop use /upload).
      log.info('[Pages] Deployment awaiting file upload', { siteId: req.params.id, deployId });
      res.json({ deployment: { id: deployId, status: 'awaiting_upload', uploadUrl: `/api/pages/sites/${req.params.id}/upload?deployment=${deployId}` } });
    }
  } catch (e) {
    sendError(res, e, 'pages');
  }
});

/**
 * POST /api/pages/sites/:id/upload — Upload static files directly (no git)
 * Accepts multipart form with files, or JSON with base64-encoded files
 */
router.post('/sites/:id/upload', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  const deploymentId = req.query.deployment;

  try {
    const site = await db.query(`SELECT * FROM user_sites WHERE id=$1 AND user_id=$2`, [req.params.id, userId]);
    if (!site.rows[0]) return res.status(404).json({ error: 'Site not found' });

    // Expect JSON body: { files: [{path: "index.html", content: "base64...", contentType: "text/html"}] }
    const { files } = req.body;
    if (!files || !Array.isArray(files) || files.length === 0) {
      return res.status(400).json({ error: 'files array required: [{path, content (base64), contentType}]' });
    }

    const pagesService = require('../services/pagesService');
    const preparedFiles = files.map(f => ({
      path: f.path,
      content: Buffer.from(f.content, 'base64'),
      contentType: f.contentType || pagesService.guessMimeType(f.path),
    }));

    const result = await pagesService.uploadSiteFiles({
      userId,
      siteSlug: site.rows[0].slug,
      siteId: req.params.id,
      deploymentId,
      files: preparedFiles,
    });

    await meter.record(userId, 'pages', 'storage', result.totalBytes / (1024 * 1024 * 1024));
    res.json({ success: true, ...result, url: `https://${site.rows[0].slug}.genofx.page` });
  } catch (e) {
    sendError(res, e, 'pages');
  }
});


router.get('/sites/:id/deployments', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  try {
    const site = await db.query(`SELECT current_deployment_id FROM user_sites WHERE id=$1 AND user_id=$2`, [req.params.id, userId]);
    if (!site.rows[0]) return res.status(404).json({ error: 'Site not found' });
    const r = await db.query(
      `SELECT d.id, d.status, d.commit_sha, d.commit_message, d.commit_author, d.deployed_by, d.trigger_type, d.duration_seconds, d.files_uploaded, d.size_bytes, d.url, d.error, d.created_at, d.completed_at,
              d.preview_slug, d.activated_at, d.build_id, b.phase AS build_phase, b.capacity AS build_capacity
         FROM site_deployments d LEFT JOIN builds b ON b.id::text = d.build_id
        WHERE d.site_id=$1 AND d.user_id=$2 ORDER BY d.created_at DESC LIMIT 20`,
      [req.params.id, userId]
    );
    res.json({ deployments: r.rows.map(d => ({ ...d, is_current: d.id === site.rows[0].current_deployment_id,
      preview_url: d.preview_slug ? `https://${d.preview_slug}.genofx.page` : null })) });
  } catch (e) {
    sendError(res, e, 'pages');
  }
});

// POST /api/pages/sites/:id/deployments/:depId/activate — go live with ANY deployment
// (rollback = activate an older one; previews = activate the newest). Atomic pointer swap.
router.post('/sites/:id/deployments/:depId/activate', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  try {
    const own = await db.query(`SELECT id FROM user_sites WHERE id=$1 AND user_id=$2`, [req.params.id, userId]);
    if (!own.rows[0]) return res.status(404).json({ error: 'Site not found' });
    const pages = require('../services/pagesService');
    const out = await pages.activateDeployment({ siteId: req.params.id, deploymentId: req.params.depId });
    res.json({ activated: true, site_slug: out.slug, url: `https://${out.slug}.genofx.page` });
  } catch (e) {
    res.status(e.status || 500).json({ error: e.message });
  }
});


// ─── GET /api/pages/sites/:id/edge-functions — list edge fns from the site ───
// Edge functions = files under a functions/ dir in the deployed site. We don't
// index them yet, so this returns [] (the UI then shows the accurate "how it
// works / none yet" state instead of erroring on a missing endpoint).
router.get('/sites/:id/edge-functions', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  try {
    const own = await db.query(`SELECT id, slug, api_function_id FROM user_sites WHERE id=$1 AND user_id=$2`, [req.params.id, userId]);
    if (!own.rows[0]) return res.status(404).json({ error: 'Site not found' });
    const fid = own.rows[0].api_function_id;
    if (!fid) return res.json({ functions: [] });
    const f = (await db.query(`SELECT id, name, slug, status, invocations, last_invoked_at FROM user_functions WHERE id::text=$1 AND user_id=$2`, [String(fid), userId])).rows[0];
    res.json({ functions: f ? [{ ...f, route: `https://${own.rows[0].slug}.genofx.page/api/*` }] : [] });
  } catch (e) { res.json({ functions: [] }); }
});

// PUT /api/pages/sites/:id/edge-function {function_id|null}: serve one of YOUR functions at {site}.genofx.page/api/*
router.put('/sites/:id/edge-function', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  try {
    const fid = req.body.function_id || null;
    if (fid) {
      const f = await db.query(`SELECT id FROM user_functions WHERE id::text=$1 AND user_id=$2`, [String(fid), userId]);
      if (!f.rows[0]) return res.status(404).json({ error: 'Function not found' });
    }
    const r = await db.query(`UPDATE user_sites SET api_function_id=$3, updated_at=NOW() WHERE id=$1 AND user_id=$2 RETURNING id, slug, api_function_id`, [req.params.id, userId, fid]);
    if (!r.rows[0]) return res.status(404).json({ error: 'Site not found' });
    res.json({ site: r.rows[0], route: fid ? `https://${r.rows[0].slug}.genofx.page/api/*` : null });
  } catch (e) { sendError(res, e, 'pages'); }
});

// ─── GET /api/pages/sites/:id/analytics — real deploy/traffic summary ────────
// ─── POST /api/pages/hit — page view from the Pages router (public; called server-to-server) ──
// Stores a daily-salted visitor hash, never the IP. Only live sites accept hits; bad input is dropped silently.
router.post('/hit', async (req, res) => {
  try {
    const { slug, path: p, visitor, bytes } = req.body || {};
    if (typeof slug !== 'string' || !/^[a-z0-9-]{1,63}$/.test(slug)) return res.status(204).end();
    const site = await db.query(`SELECT id FROM user_sites WHERE slug=$1 AND status IN ('live','deployed') LIMIT 1`, [slug]);
    if (!site.rows[0]) return res.status(204).end();
    await db.query(`CREATE TABLE IF NOT EXISTS site_page_hits (site_id TEXT NOT NULL, path TEXT NOT NULL, visitor TEXT NOT NULL, bytes BIGINT DEFAULT 0, at TIMESTAMPTZ DEFAULT NOW())`);
    await db.query(`CREATE INDEX IF NOT EXISTS site_page_hits_site_at ON site_page_hits (site_id, at)`);
    await db.query(`INSERT INTO site_page_hits (site_id, path, visitor, bytes) VALUES ($1,$2,$3,$4)`,
      [String(site.rows[0].id), String(p || '/').slice(0, 300), String(visitor || '').slice(0, 64), Math.max(0, parseInt(bytes, 10) || 0)]);
    res.status(204).end();
  } catch (e) { res.status(204).end(); }
});

router.get('/sites/:id/analytics', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  try {
    const own = await db.query(`SELECT storage_bytes, file_count, last_deployed_at FROM user_sites WHERE id=$1 AND user_id=$2`, [req.params.id, userId]);
    if (!own.rows[0]) return res.status(404).json({ error: 'Site not found' });
    const deploys = await db.query(
      `SELECT COUNT(*) total, COUNT(*) FILTER (WHERE status IN ('live','success')) succeeded,
              COUNT(*) FILTER (WHERE status='failed') failed
       FROM site_deployments WHERE site_id=$1`, [req.params.id]
    ).catch(() => ({ rows: [{}] }));
    const series = await db.query(
      `SELECT DATE(created_at) AS d, COUNT(*) c FROM site_deployments
       WHERE site_id=$1 AND created_at >= NOW() - INTERVAL '30 days' GROUP BY DATE(created_at) ORDER BY d`,
      [req.params.id]
    ).catch(() => ({ rows: [] }));
    const views = await db.query(
      `SELECT COUNT(*) FILTER (WHERE at >= NOW() - INTERVAL '24 hours') AS views_24h,
              COUNT(DISTINCT visitor) FILTER (WHERE at >= NOW() - INTERVAL '24 hours') AS visitors_24h,
              COALESCE(SUM(bytes) FILTER (WHERE at >= NOW() - INTERVAL '24 hours'), 0) AS bytes_24h
       FROM site_page_hits WHERE site_id=$1`, [req.params.id]).catch(() => ({ rows: [{}] }));
    const timeline = await db.query(
      `SELECT DATE(at) AS d, COUNT(*) c FROM site_page_hits WHERE site_id=$1 AND at >= NOW() - INTERVAL '7 days' GROUP BY DATE(at) ORDER BY d`,
      [req.params.id]).catch(() => ({ rows: [] }));
    const top = await db.query(
      `SELECT path, COUNT(*) c FROM site_page_hits WHERE site_id=$1 AND at >= NOW() - INTERVAL '7 days' GROUP BY path ORDER BY c DESC LIMIT 10`,
      [req.params.id]).catch(() => ({ rows: [] }));
    const v = views.rows[0] || {};
    const d = deploys.rows[0] || {};
    res.json({
      pageviews_24h: parseInt(v.views_24h || 0),
      unique_visitors: parseInt(v.visitors_24h || 0),
      bandwidth_24h: parseInt(v.bytes_24h || 0),
      timeline: timeline.rows.map((r) => ({ label: new Date(r.d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }), views: parseInt(r.c) })),
      top_pages: top.rows.map((r) => ({ path: r.path, views: parseInt(r.c) })),
      deployments: { total: parseInt(d.total || 0), succeeded: parseInt(d.succeeded || 0), failed: parseInt(d.failed || 0) },
      storage_bytes: parseInt(own.rows[0].storage_bytes || 0),
      file_count: parseInt(own.rows[0].file_count || 0),
      last_deployed_at: own.rows[0].last_deployed_at,
      series: series.rows.map(r => ({ day: r.d, deploys: parseInt(r.c) })),
    });
  } catch (e) { if (e.code === '42P01') return res.json({ deployments: {}, series: [] }); res.json({ deployments: {}, series: [] }); }
});

// ─── Publish from AI Project (creates site from project file_tree) ───────────
router.post('/publish-from-project', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  const { projectId, slug } = req.body;
  if (!projectId) return res.status(400).json({ error: 'projectId required' });

  try {
    // Get project file_tree
    const projectR = await db.query(`SELECT id, name, file_tree, publish_slug FROM ai_projects WHERE id=$1 AND user_id=$2`, [projectId, userId]);
    if (!projectR.rows[0]) return res.status(404).json({ error: 'Project not found' });
    const project = projectR.rows[0];
    const fileTree = project.file_tree || {};

    // Generate slug (sanitize a user-passed slug to valid subdomain chars)
    const rawSlug = slug || project.publish_slug || project.name;
    const siteSlug = String(rawSlug).toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || `site-${projectId.slice(0, 8)}`;

    // Flatten file_tree
    const files = [];
    function flatten(obj, prefix = '') {
      for (const [key, value] of Object.entries(obj)) {
        if (typeof value === 'string') {
          files.push({ path: prefix + key, content: Buffer.from(value, 'utf8') });
        } else if (typeof value === 'object' && value !== null) {
          flatten(value, prefix + key + '/');
        }
      }
    }
    flatten(fileTree);
    // never publish backend source (functions/ is mirrored into the tree for the agent) as a public static asset
    const { isServerSidePath } = require('../services/projectKind');
    for (let i = files.length - 1; i >= 0; i--) if (isServerSidePath(files[i].path)) files.splice(i, 1);

    if (files.length === 0) return res.status(400).json({ error: 'No files in project to publish' });

    // A Vite/React/TS project is SOURCE — uploading it raw publishes a blank page. Tell the client to build first
    // (the workspace builds it in the user's browser and calls /publish-built).
    if (require('../services/projectKind').needsBuild(fileTree)) {
      return res.status(409).json({ error: 'This project has a build step (Vite/React). It must be built before publishing.', code: 'needs_build', slug: siteSlug });
    }

    const out = await publishToPages({ userId, projectId, projectName: project.name, siteSlug, files });
    res.json(out);
  } catch (e) {
    res.status(e.status || 500).json({ error: e.message, code: e.code });
  }
});

/** Upload files to the site's R2 prefix, upsert the site record, point the project at it, log the deploy. */
async function publishToPages({ userId, projectId, projectName, siteSlug, files }) {
  const pagesService = require('../services/pagesService');
  // A slug belongs to ONE user. Check BEFORE uploading — publishing to someone else's slug would overwrite their files.
  const owner = await db.query(`SELECT user_id FROM user_sites WHERE slug=$1`, [siteSlug]);
  if (owner.rows[0] && String(owner.rows[0].user_id) !== String(userId)) {
    throw Object.assign(new Error(`The site name "${siteSlug}" is already taken. Choose another name.`), { status: 409, code: 'slug_taken' });
  }
  await pagesService.uploadSiteFiles({
    userId,
    siteSlug,
    siteId: projectId,
    files: files.map(f => ({ path: f.path, content: f.content, contentType: pagesService.guessMimeType(f.path) })),
  });
  // user_sites is unique on (slug) only — the previous ON CONFLICT (user_id, slug) is not a valid arbiter and made every
  // publish fail with a 500 AFTER uploading. The WHERE keeps an existing site owned by whoever owns it.
  await db.query(
    `INSERT INTO user_sites (user_id, name, slug, source, status)
     VALUES ($1, $2, $3, 'ai-builder', 'active')
     ON CONFLICT (slug) DO UPDATE SET status='active', updated_at=NOW() WHERE user_sites.user_id::text = $1::text`,
    [userId, projectName, siteSlug]
  );
  await db.query(`UPDATE ai_projects SET publish_slug=$2, updated_at=NOW() WHERE id=$1`, [projectId, siteSlug]);
  try { require('../services/analyticsEngine').logDeploy(projectId, userId, 'ai-builder', 'success'); } catch {}
  return { success: true, url: `https://${siteSlug}.genofx.page`, slug: siteSlug, files_published: files.length };
}

// ─── Publish a BUILT project (Vite/React output built in the user's browser) ───
// Body: { projectId, slug?, files: [{ path, content_base64 }] }   (the contents of dist/)
// The client built the project with `npm run build` inside WebContainer; we validate hard and upload the output.
const BUILT_MAX_FILES = 800, BUILT_MAX_BYTES = 7 * 1024 * 1024, BUILT_MAX_FILE = 5 * 1024 * 1024;
router.post('/publish-built', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  const { projectId, slug, files: incoming } = req.body || {};
  if (!projectId) return res.status(400).json({ error: 'projectId required' });
  if (!Array.isArray(incoming) || incoming.length === 0) return res.status(400).json({ error: 'files required' });
  if (incoming.length > BUILT_MAX_FILES) return res.status(413).json({ error: `Too many files (max ${BUILT_MAX_FILES})` });

  const files = []; let total = 0;
  for (const f of incoming) {
    let p = typeof f?.path === 'string' ? f.path.replace(/\\/g, '/').replace(/^\.?\/+/, '') : '';
    if (!p || p.length > 240 || p.split('/').some((seg) => seg === '..' || seg === '.' || seg === '') || /[\u0000-\u001f]/.test(p)) return res.status(400).json({ error: `Invalid file path: ${JSON.stringify(f?.path)}` });
    if (typeof f.content_base64 !== 'string') return res.status(400).json({ error: `Missing content for ${p}` });
    const buf = Buffer.from(f.content_base64, 'base64');
    if (buf.length > BUILT_MAX_FILE) return res.status(413).json({ error: `${p} is too large (max ${BUILT_MAX_FILE / 1048576} MB per file)` });
    total += buf.length;
    if (total > BUILT_MAX_BYTES) return res.status(413).json({ error: `Build output too large (max ${BUILT_MAX_BYTES / 1048576} MB)` });
    files.push({ path: p, content: buf });
  }
  if (!files.some((f) => f.path === 'index.html')) return res.status(400).json({ error: 'The build output has no index.html at its root — check the project\'s build settings (output directory).' });

  try {
    const projectR = await db.query(`SELECT id, name, publish_slug FROM ai_projects WHERE id=$1 AND user_id=$2`, [projectId, userId]);
    if (!projectR.rows[0]) return res.status(404).json({ error: 'Project not found' });
    const project = projectR.rows[0];
    const rawSlug = slug || project.publish_slug || project.name;
    const siteSlug = String(rawSlug).toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || `site-${String(projectId).slice(0, 8)}`;
    res.json(await publishToPages({ userId, projectId, projectName: project.name, siteSlug, files }));
  } catch (e) {
    res.status(e.status || 500).json({ error: e.message, code: e.code });
  }
});

// ─── Custom Domains for Pages sites ──────────────────────────────────────────
router.get('/sites/:id/domains', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  try {
    const site = await db.query(`SELECT id, slug, custom_domain FROM user_sites WHERE id=$1 AND user_id=$2`, [req.params.id, userId]);
    if (!site.rows[0]) return res.status(404).json({ error: 'Site not found' });
    const domains = site.rows[0].custom_domain ? [{ domain: site.rows[0].custom_domain, status: 'active' }] : [];
    res.json({ domains, cname_target: `${site.rows[0].slug}.genofx.page` });
  } catch (e) { res.json({ domains: [] }); }
});

router.post('/sites/:id/domains', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  const { domain } = req.body;
  if (!domain) return res.status(400).json({ error: 'domain required' });

  try {
    const site = await db.query(`SELECT id, slug FROM user_sites WHERE id=$1 AND user_id=$2`, [req.params.id, userId]);
    if (!site.rows[0]) return res.status(404).json({ error: 'Site not found' });

    // Verify CNAME exists (basic DNS check)
    const cnameTarget = `${site.rows[0].slug}.genofx.page`;
    let verified = false;
    try {
      const dns = require('dns').promises;
      const records = await dns.resolveCname(domain);
      verified = records.some(r => r === cnameTarget || r.endsWith('.genofx.page'));
    } catch { /* DNS lookup failed — domain not yet pointed */ }

    await db.query(`UPDATE user_sites SET custom_domain=$2, updated_at=NOW() WHERE id=$1`, [req.params.id, domain]);

    res.json({
      domain,
      verified,
      cname_target: cnameTarget,
      instructions: verified ? 'Domain verified and active!' : `Add a CNAME record pointing ${domain} to ${cnameTarget}`,
    });
  } catch (e) { sendError(res, e, 'pages'); }
});

router.delete('/sites/:id/domains', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  try {
    await db.query(`UPDATE user_sites SET custom_domain=NULL, updated_at=NOW() WHERE id=$1 AND user_id=$2`, [req.params.id, userId]);
    res.json({ removed: true });
  } catch (e) { sendError(res, e, 'pages'); }
});

// ─── POST /api/pages/deploy-from-github — Called by GHA inject-workflow ──────
// Receives a built zip archive from GitHub Actions, extracts it, uploads to R2,
// marks site live. Authenticated by GENOFX_DEPLOY_TOKEN (service token, 365d).
router.post('/deploy-from-github', async (req, res) => {
  const token = (req.headers.authorization || '').replace('Bearer ', '');
  if (!token) return res.status(401).json({ error: 'Missing deploy token' });

  try {
    const localAuth = require('../services/localAuthService');
    const payload = localAuth.verifyAccessToken(token);
    const userId = payload.sub || payload.id;

    const repo = req.body.repo || req.query.repo || '';

    // Find the site linked to this repo
    const siteR = await db.query(
      `SELECT * FROM user_sites WHERE user_id=$1 AND (git_url LIKE $2 OR git_url=$3) LIMIT 1`,
      [userId, `%${repo}%`, `https://github.com/${repo}`]
    );
    if (!siteR.rows[0]) return res.status(404).json({ error: `No site linked to repo ${repo}` });
    const site = siteR.rows[0];

    // Read zip from request body (multipart: field "archive")
    const multer = require('multer');
    const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 100 * 1024 * 1024 } });
    await new Promise((resolve, reject) => upload.single('archive')(req, res, (err) => err ? reject(err) : resolve()));

    const zipBuffer = req.file?.buffer;
    if (!zipBuffer || zipBuffer.length < 10) return res.status(400).json({ error: 'No archive received' });

    // Extract and upload to R2
    const JSZip = require('jszip');
    const zip = await JSZip.loadAsync(zipBuffer);
    const pagesService = require('../services/pagesService');
    const files = [];
    const filePromises = [];
    zip.forEach((relativePath, zipEntry) => {
      if (!zipEntry.dir) {
        filePromises.push(zipEntry.async('nodebuffer').then(buf => {
          files.push({ path: relativePath, content: buf, contentType: pagesService.guessMimeType(relativePath) });
        }));
      }
    });
    await Promise.all(filePromises);

    await pagesService.uploadSiteFiles({ userId, siteSlug: site.slug, siteId: site.id, files });

    // Mark live
    await db.query(
      `UPDATE user_sites SET status='live', file_count=$2, last_deployed_at=NOW(), updated_at=NOW() WHERE id=$1`,
      [site.id, files.length]
    );

    log.info('[Pages] deploy-from-github success', { siteId: site.id, slug: site.slug, files: files.length });
    res.json({ deployed: true, url: `https://${site.slug}.genofx.page`, files: files.length });
  } catch (e) {
    log.error('[Pages] deploy-from-github failed', { error: e.message });
    sendError(res, e, 'pages');
  }
});

/** Build source per site: 'genofx' (our Fargate builder, default) or 'ci' (the repo's GitHub Actions). */
router.put('/sites/:id/build-source', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  const source = req.body && req.body.source;
  if (!['genofx', 'ci'].includes(source)) return res.status(400).json({ error: "source must be 'genofx' or 'ci'" });
  try {
    await db.query(`ALTER TABLE user_sites ADD COLUMN IF NOT EXISTS build_source TEXT DEFAULT 'genofx'`);
    const own = await db.query(`SELECT * FROM user_sites WHERE id=$1 AND user_id=$2`, [req.params.id, userId]);
    if (!own.rows[0]) return res.status(404).json({ error: 'Site not found' });
    const s = own.rows[0];
    let setup = null;
    if (source === 'ci') {
      const m = /github\.com[/:]([^/]+)\/([^/.]+?)(?:\.git)?\/?$/.exec(String(s.git_url || ''));
      if (!m) return res.status(400).json({ error: 'CI builds need a GitHub repository linked to this site.' });
      setup = await require('../services/gitBuildService').setupGithubBuild({
        userId, owner: m[1], repo: m[2], service: 'pages', framework: s.framework, slug: s.slug, name: s.name,
        buildCommand: s.build_command, outputDir: s.output_dir, branch: s.branch,
      });
    }
    await db.query(`UPDATE user_sites SET build_source=$2, updated_at=NOW() WHERE id=$1`, [s.id, source]);
    res.json({ site_id: s.id, build_source: source, setup });
  } catch (e) { res.status(e.status || 500).json({ error: e.message }); }
});

module.exports = router;
