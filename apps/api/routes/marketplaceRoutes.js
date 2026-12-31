const { sendError } = require('../utils/sendError');
/**
 * marketplaceRoutes #27 — Deploy from curated marketplace
 * FIXED: includes env_schema + requires_db auto-provisioning
 */
const express = require('express');
const router = express.Router();
const { requireAuth } = require('../middleware/auth');
const db = require('../config/db');
const { deployFromTemplate } = require('../services/hostingService');
const { log } = require('../utils/logger');

// ── GET All Marketplace Apps ────────────────────────────────────
router.get('/', async (_req, res) => {
  try {
    const { rows } = await db.query(
      `SELECT id, slug, name, tagline, category, description, icon_url, image, docker_image, docker_tag, framework_type,
              default_port, featured, env_schema, ram_default_mb, requires_db, db_type
       FROM marketplace_apps ORDER BY sort_order, name`
    );
    res.json({ apps: rows });
  } catch (e) { sendError(res, e, 'marketplaceRoutes'); }
});

// ── GET Single Marketplace App ──────────────────────────────────
router.get('/:slug', async (req, res) => {
  try {
    const { rows } = await db.query(
      `SELECT id, slug, name, tagline, category, description, icon_url, image, docker_image, docker_tag, framework_type,
              default_port, featured, env_schema, ram_default_mb, requires_db, db_type
       FROM marketplace_apps WHERE slug = $1`, [req.params.slug]
    );
    if (!rows[0]) return res.status(404).json({ error: 'App not found' });
    res.json({ app: rows[0] });
  } catch (e) { sendError(res, e, 'marketplaceRoutes'); }
});

// ── POST Deploy Marketplace App ─────────────────────────────────
router.post('/:slug/deploy', requireAuth, async (req, res) => {
  try {
    const { slug } = req.params;
    // Accept both the newer field names and the frontend's current ones.
    const ram_mb = req.body.ram_mb ?? req.body.ram_limit_mb;
    const env_vars = req.body.env_vars ?? req.body.env;
    const name = req.body.name;
    // JWT subject is the cognito_username in `sub` (there is no `id` claim).
    const userId = req.user?.sub || req.user?.id;
    if (!userId) return res.status(401).json({ error: 'Unauthorized' });
    // Derive a DNS-safe subdomain from the explicit value or the app name.
    const slugify = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
    const subdomain = slugify(req.body.subdomain || name || slug) || `app-${Date.now().toString(36)}`;

    // Fetch marketplace app
    const { rows: apps } = await db.query(
      `SELECT id, name, docker_image, framework_type, env_schema, ram_default_mb, default_port, requires_db, db_type, platform_config
       FROM marketplace_apps WHERE slug = $1`, [slug]
    );
    if (!apps[0]) return res.status(404).json({ error: 'Marketplace app not found' });
    const mkapp = apps[0];

    // Get user's plan + check RAM limits (from plan_ram_policies).
    // userId is the cognito_username (JWT sub), so match on that OR the numeric id.
    const { rows: users } = await db.query(
      `SELECT plan FROM users WHERE cognito_username=$1 OR id::text=$1 LIMIT 1`, [String(userId)]
    );
    const plan = users[0]?.plan || 'free';
    const { rows: policies } = await db.query(
      `SELECT max_hosting_ram_mb, max_hosting_apps, allow_always_on FROM plan_ram_policies WHERE plan=$1`, [plan]
    );
    const policy = policies[0] || { max_hosting_ram_mb: 256, max_hosting_apps: 1, allow_always_on: false };

    const requestedRam = ram_mb || mkapp.ram_default_mb || 256;
    if (requestedRam > policy.max_hosting_ram_mb) {
      return res.status(400).json({ error: `Plan ${plan} is limited to ${policy.max_hosting_ram_mb} MB RAM. Upgrade your plan.` });
    }

    // App-slot limit — credit-only unlock model (see Usage → Limits).
    try {
      const itemLimit = require('../services/itemLimitService');
      const lim = await itemLimit.check(userId, 'hosting');
      if (!lim.allowed) {
        return res.status(403).json({ error: `You've used all ${lim.total} hosted-app slot(s). Unlock +1 permanently for $${(lim.price / 100).toFixed(2)} in Usage → Limits, or delete an app.`, code: 'item_limit_reached', limit: lim });
      }
    } catch { /* non-fatal */ }

    // Build final env vars from env_schema defaults + user overrides
    // env_schema is jsonb → already parsed by pg driver, or may be string if stored differently
    // env_schema may be a JSON array, a JSON string, or (on some rows) an object. Only an array of fields is valid.
    let baseEnv = mkapp.env_schema;
    if (typeof baseEnv === 'string') { try { baseEnv = JSON.parse(baseEnv || '[]'); } catch { baseEnv = []; } }
    if (!Array.isArray(baseEnv)) baseEnv = [];
    const parsedUserEnv = typeof env_vars === 'string' ? JSON.parse(env_vars) : (env_vars || {});
    const finalEnv = { ...parsedUserEnv };
    for (const field of baseEnv) {
      if (field.required && !parsedUserEnv[field.key] && field.default !== null && field.default !== undefined) {
        finalEnv[field.key] = field.default;
      }
    }

    // Deploy via Coolify (native Docker, not build server)
    const finalImage = mkapp.docker_image;
    const [img, tag] = finalImage.includes(':') ? finalImage.split(':') : [finalImage, 'latest'];

    // Build platform_config payload (from marketplace template or user override)
    let platformConfig = null;
    // Only a real compose file counts. An empty object or blank string means: use the default container.
    const pc = typeof mkapp.platform_config === 'string' ? mkapp.platform_config.trim() : '';
    if (pc) platformConfig = { filename: 'docker-compose.yml', content: pc };

    // First deploy
    const domain = `${subdomain}.genofx.app`;
    const regionIn = req.body.region ? String(req.body.region) : null;
    if (regionIn && !require('../config/hostingRegions').isKnownRegion(regionIn)) return res.status(400).json({ error: 'Unknown region', code: 'unknown_region' });
    let deployed = await deployFromTemplate({
      userId, subdomain, domain, region: regionIn,
      dockerImage: img,
      dockerTag: tag,
      framework: 'docker',
      envVars: finalEnv,
      name: name || mkapp.name,
      ramLimit: requestedRam,
      platformConfig,
      requiresDb: mkapp.requires_db === true,
      dbType: mkapp.db_type || 'postgres',
      port: mkapp.default_port || 3000,
      background: true,
    });

    res.status(201).json({ ok: true, app: deployed.app, app_id: deployed.app?.id, domain });
  } catch (e) {
    log.error('[marketplace] Deploy failed', { slug: req.params.slug, error: e.message });
    if (e.code === 'no_capacity_region') return res.status(503).json({ error: e.message, code: e.code });
    sendError(res, e, 'marketplaceRoutes');
  }
});

module.exports = router;
