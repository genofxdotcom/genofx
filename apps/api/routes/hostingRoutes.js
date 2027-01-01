const { sendError } = require('../utils/sendError');
/**
 * GenofX AI Hosting — deploy any app/repo to our Coolify VPS fleet.
 *
 * Coolify is internal; users only see GenofX. Endpoints are user-scoped by
 * user_id = req.user.sub. See .kiro/plans/ai-hosting-backend.md.
 */
const express = require('express');
const router = express.Router();
const { requireAuth } = require('../middleware/auth');
const db = require('../config/db');
require('../services/deployInfo').ensure();
// the app's favicon column (set by services/hosting/favicon.js); created here so the list never reads a missing column
db.query('ALTER TABLE hosting_apps ADD COLUMN IF NOT EXISTS icon_data TEXT').catch(() => {});
const { log } = require('../utils/logger');
const hosting = require('../services/hostingService');
require('../services/hostingDedicated'); // adds the plan columns before metering reads them
const scheduler = require('../services/hostingScheduler');

function slugify(s) {
  return String(s || '').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
}

// Decide the Coolify build pack + defaults. Explicit user choices always win.
//   auto       → nixpacks (auto-detects Node/Python/Go/Rust/PHP/Ruby/Java/… and runs install+build)
//   nixpacks   → same, explicit
//   dockerfile → build the repo's own Dockerfile
//   static     → serve a folder as-is (optionally after a build command)
// We intentionally do NOT default a build command: forcing `npm run build` broke every
// non-Node repo. nixpacks picks the right commands per language when none are given.
const BUILD_PACKS = ['auto', 'nixpacks', 'dockerfile', 'static'];
// Coolify requires directory fields to be absolute-style paths ("/", "/dist", "/apps/web").
function normDir(v) {
  const t = String(v || '').trim().replace(/^\.\//, '').replace(/\/+$/, '');
  if (!t || t === '.') return null;
  return t.startsWith('/') ? t : '/' + t;
}
function inferBuild({ framework, is_static, build_pack }) {
  const fw = (framework || '').toLowerCase();
  const bp = BUILD_PACKS.includes(build_pack) ? build_pack : 'auto';
  if (bp === 'static' || is_static || fw === 'static' || fw === 'html') {
    return { is_static: true, build_pack: 'static', publish_directory: '/', build_command: null };
  }
  if (bp === 'dockerfile') return { is_static: false, build_pack: 'dockerfile', build_command: null, publish_directory: null };
  const out = { next: '.next', nuxt: '.output/public', astro: 'dist', vite: 'dist', react: 'dist', vue: 'dist', svelte: 'build', sveltekit: 'build', gatsby: 'public' }[fw];
  return { is_static: false, build_pack: 'nixpacks', build_command: null, publish_directory: out || undefined };
}

// ─── POST /api/hosting/detect — look at a repo's files and recommend how to build it ─────────
// Fetches the repo's root file list + a few key files (package.json, Procfile, Dockerfile, …) from
// GitHub/GitLab and returns a build recommendation so the UI can pre-fill the deploy form. No user
// input needed beyond the repo URL. Best-effort: on any failure returns a safe auto-detect default.
async function fetchRepoManifest(gitRepo, branch, userId) {
  const detector = require('../services/repoManifestDetector');
  const m = /github\.com\/([^/]+)\/([^/.]+)/i.exec(gitRepo || '');
  const gl = /gitlab\.com\/(.+?)(?:\.git)?$/i.exec(gitRepo || '');
  const KEY = ['package.json', 'Procfile', 'Dockerfile', 'Containerfile', 'docker-compose.yml', 'docker-compose.yaml', 'compose.yml', 'compose.yaml', 'requirements.txt', 'pyproject.toml', 'Gemfile', 'go.mod', 'composer.json', 'Cargo.toml', 'genofx.toml', 'nixpacks.toml'];
  try {
    if (m) {
      const [, owner, repo] = m;
      let tok = null; try { tok = (await db.query(`SELECT access_token FROM github_connections WHERE user_id=$1 AND is_active=true ORDER BY is_default DESC LIMIT 1`, [userId])).rows[0]?.access_token; } catch {}
      const h = { 'User-Agent': 'GenofX', ...(tok ? { Authorization: `Bearer ${tok}` } : {}) };
      const tree = await fetch(`https://api.github.com/repos/${owner}/${repo}/git/trees/${encodeURIComponent(branch || 'HEAD')}`, { headers: h }).then(r => r.ok ? r.json() : null).catch(() => null);
      const files = (tree?.tree || []).filter(n => n.type === 'blob' && !n.path.includes('/')).map(n => n.path);
      if (!files.length) return detector.detect([]);
      const contents = {};
      await Promise.all(KEY.filter(k => files.includes(k)).map(async k => {
        const c = await fetch(`https://api.github.com/repos/${owner}/${repo}/contents/${k}?ref=${encodeURIComponent(branch || '')}`, { headers: { ...h, Accept: 'application/vnd.github.raw' } }).then(r => r.ok ? r.text() : null).catch(() => null);
        if (c) contents[k] = c;
      }));
      return detector.detect(files, { contents, source: 'repo' });
    }
    if (gl) {
      const proj = encodeURIComponent(gl[1]);
      let tok = null; try { tok = (await db.query(`SELECT access_token FROM gitlab_connections WHERE user_id=$1 AND is_active=true ORDER BY is_default DESC LIMIT 1`, [userId])).rows[0]?.access_token; } catch {}
      const h = tok ? { 'PRIVATE-TOKEN': tok } : {};
      const tree = await fetch(`https://gitlab.com/api/v4/projects/${proj}/repository/tree?per_page=100`, { headers: h }).then(r => r.ok ? r.json() : null).catch(() => null);
      const files = (tree || []).filter(n => n.type === 'blob').map(n => n.name);
      if (!files.length) return detector.detect([]);
      const contents = {};
      await Promise.all(KEY.filter(k => files.includes(k)).map(async k => {
        const c = await fetch(`https://gitlab.com/api/v4/projects/${proj}/repository/files/${encodeURIComponent(k)}/raw?ref=${encodeURIComponent(branch || 'HEAD')}`, { headers: h }).then(r => r.ok ? r.text() : null).catch(() => null);
        if (c) contents[k] = c;
      }));
      return detector.detect(files, { contents, source: 'repo' });
    }
  } catch { /* fall through */ }
  return detector.detect([]);
}

router.post('/detect', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  const { git_repo, git_branch } = req.body || {};
  if (!git_repo) return res.status(400).json({ error: 'git_repo required' });
  try {
    const rec = await fetchRepoManifest(git_repo, git_branch, userId);
    res.json({ recommendation: rec });
  } catch (e) { res.json({ recommendation: require('../services/repoManifestDetector').detect([]) }); }
});

// ─── GET /api/hosting/apps — list ────────────────────────────────────────────
router.get('/apps', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  try {
    const r = await db.query(
      `SELECT a.id, a.name, a.slug, a.framework, a.is_static, a.status, a.domain, a.custom_domain, a.icon_data,
              a.ram_limit_mb, a.source_type, a.git_repo, a.last_deploy_at, a.created_at, n.region
       FROM hosting_apps a LEFT JOIN hosting_nodes n ON n.id=a.node_id
       WHERE a.user_id=$1 AND a.status!='deleted' ORDER BY a.updated_at DESC`,
      [userId]
    );
    res.json({ apps: r.rows });
  } catch (e) {
    if (e.code === '42P01') return res.json({ apps: [] }); // table not migrated yet
    sendError(res, e, 'hostingRoutes');
  }
});

// ─── POST /api/hosting/apps — create + deploy ────────────────────────────────
router.post('/apps', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  const { name, source_type, git_repo, git_branch, framework, is_static,
          ram_limit_mb, env, custom_domain, private_key, docker_image, port,
          build_pack, install_command, build_command, start_command, publish_directory, base_directory } = req.body;
  if (!source_type) return res.status(400).json({ error: 'source_type required' });
  if ((source_type === 'github' || source_type === 'gitlab' || source_type === 'git' || source_type === 'private_repo') && !git_repo) {
    return res.status(400).json({ error: 'git_repo required for this source type' });
  }
  if (source_type === 'docker' && !docker_image) {
    return res.status(400).json({ error: 'docker_image required (e.g. nginx:latest or ghcr.io/org/app:tag)' });
  }

  const ram = Math.min(Math.max(parseInt(ram_limit_mb || 256, 10), 128), 2048);
  const slug = slugify(name || docker_image?.split('/').pop()?.split(':')[0] || (git_repo || '').split('/').pop() || `app-${Date.now()}`) || `app-${Date.now()}`;

  // Idempotency: a double-click or frontend retry must NEVER launch a second deploy
  // of the same slug — the user's postiz deploy fired twice and the two `compose up`s
  // raced each other to death. If this user already owns this slug in a live state, return it.
  const dupe = await db.query(
    `SELECT * FROM hosting_apps WHERE user_id=$1 AND slug=$2 AND status IN ('provisioning','building','running') LIMIT 1`,
    [userId, slug]).catch(() => ({ rows: [] }));
  if (dupe.rows[0]) {
    return res.status(200).json({ app: dupe.rows[0], url: `https://${slug}.${(process.env.HOSTING_DOMAIN || 'genofx.app')}`, existing: true });
  }
  const build = source_type === 'docker'
    ? { is_static: false, build_pack: 'dockerimage', build_command: null, publish_directory: null }
    : inferBuild({ framework, is_static, build_pack });

  // AUTO-DETECT from the repo's own files when the user didn't choose a build method or commands.
  // This is the "less load on the user" path: point us at a repo and we read package.json / go.mod /
  // Dockerfile / requirements.txt / Procfile / ... and fill in the build pack, commands and port.
  let detected = null;
  if (source_type !== 'docker' && git_repo && (!build_pack || build_pack === 'auto') && !install_command && !build_command && !start_command) {
    try {
      detected = await fetchRepoManifest(git_repo, git_branch, userId);
      if (detected && detected.confidence !== 'fallback') {
        if (detected.build_pack === 'dockerfile') build.build_pack = 'dockerfile';
        // A repo with docker-compose.yml → Coolify's native Docker Compose build pack
        // (clones the repo and runs the compose file itself, incl. `build:` contexts).
        else if (detected.build_pack === 'compose') build.build_pack = 'dockercompose';
        else if (detected.build_pack === 'static' || detected.is_static) { build.build_pack = 'static'; build.is_static = true; build.publish_directory = detected.publish_directory || '/'; }
        else build.build_pack = 'nixpacks';
      }
    } catch { /* non-fatal; fall back to nixpacks auto-detect on the build host */ }
  }

  // ─── Credit balance check: user must have enough credits to pay for at least 1 month ───
  const { canAffordHosting } = require('../services/creditService');
  const afford = await canAffordHosting(userId, ram, 1);
  if (!afford.ok) {
    return res.status(402).json({
      error: `Insufficient credits. This app needs $${(afford.cost_cents / 100).toFixed(2)}/month. Your balance: $${(afford.balance_cents / 100).toFixed(2)}. Load credits to deploy.`,
      code: 'insufficient_credits',
      required_cents: afford.cost_cents,
      balance_cents: afford.balance_cents,
    });
  }

  // App-slot limit — unified with the credit-only unlock model: N free, then unlock more
  // PERMANENTLY with a one-time credit payment from the Usage → Limits section (itemLimitService).
  try {
    const itemLimit = require('../services/itemLimitService');
    const lim = await itemLimit.check(userId, 'hosting');
    if (!lim.allowed) {
      return res.status(403).json({
        error: `You've used all ${lim.total} hosted-app slot(s) (${lim.current}/${lim.total}). Unlock +1 permanently for $${(lim.price / 100).toFixed(2)} in Usage → Limits, or delete an app.`,
        code: 'item_limit_reached', item_type: 'hosting', limit: lim,
      });
    }
  } catch (e) { if (e.code === 'ITEM_LIMIT_REACHED') return res.status(403).json({ error: e.message, code: 'item_limit_reached', limit: e.limitInfo }); }

  // Pick a node with capacity.
  // Region: optional. Automatic (none) uses any node; a chosen region places only there.
  const regionIn = req.body.region ? String(req.body.region) : null;
  if (regionIn && !require('../config/hostingRegions').isKnownRegion(regionIn)) return res.status(400).json({ error: 'Unknown region', code: 'unknown_region' });
  // Dedicated plan: a whole node for this app (Docker image for now). The node starts, then the app deploys onto it.
  if (req.body.plan && String(req.body.plan).startsWith('dedicated-')) {
    const plan = require('../config/hostingPlans').planById(String(req.body.plan));
    if (!plan) return res.status(400).json({ error: 'Unknown plan', code: 'unknown_plan' });
    if (source_type !== 'docker' || !docker_image) return res.status(400).json({ error: 'Dedicated plans run a Docker image for now. Pick a Docker image, or a marketplace app.', code: 'dedicated_needs_image' });
    const portIn = parseInt(port, 10);
    if (!portIn) return res.status(400).json({ error: 'Set the container port for a dedicated app.', code: 'port_required' });
    const afford = await require('../services/creditService').canAffordHosting(userId, plan.ram_mb, 1);
    if (!afford.ok) return res.status(402).json({ error: `Insufficient credits for the ${plan.label} plan.`, code: 'insufficient_credits' });
    require('../services/hostingDedicated').startDedicated({ userId, slug, name: name || slug, plan, region: regionIn || 'ap-south-1', dockerImage: docker_image, dockerTag: req.body.docker_tag || 'latest', port: portIn, envVars: req.body.env || {} })
      .catch((e) => log.error('[dedicated] start failed', { slug, error: e.message }));
    return res.status(202).json({ ok: true, status: 'starting', slug, plan: plan.id, region: regionIn || 'ap-south-1' });
  }

  const node = await scheduler.pickNode(ram, undefined, regionIn).catch(() => null);
  if (!node) {
    const rn = regionIn ? require('../config/hostingRegions').regionOf(regionIn) : null;
    return res.status(503).json({ error: rn ? `No capacity in ${rn.name} right now. A server is starting there: try again in about 5 minutes, or pick another region or automatic.` : 'No hosting capacity available right now. Our team has been notified.', code: rn ? 'no_capacity_region' : 'no_capacity' });
  }

  // Per-app DNS: the record points at the node the app lands on (a region node has its own IP).
  try {
    const nodeIp = await require('../services/hosting/dockerAdapter').resolveNodeIp(node.aws_instance_id, node.region);
    await require('../services/hostingDns').upsertAppRecord(slug, nodeIp);
  } catch (e) { log.warn('[hosting] app DNS record not set', { slug, error: e.message }); }

  // Docker: read the image's declared port + CPU architectures from its registry BEFORE deploying.
  // Exposing the wrong port is the #1 cause of "502 Bad Gateway"; an amd64-only image can never
  // start on our ARM64 hosts. Best-effort — if the registry is unreachable we just fall back.
  let detectedPort = null;
  if (source_type === 'docker') {
    const parts = String(docker_image).replace(/^https?:\/\//, '').split(':');
    const hasTag = parts.length > 1 && !parts[parts.length - 1].includes('/');
    const meta = await require('../services/imageMetaService')
      .inspectImage(hasTag ? parts.slice(0, -1).join(':') : parts.join(':'), req.body.docker_tag || (hasTag ? parts[parts.length - 1] : 'latest'));
    if (meta && meta.arm64 === false) {
      return res.status(422).json({
        error: `This image has no ARM64 build (it only publishes ${meta.platforms.join(', ') || 'x86'}). Our servers run ARM64, so it cannot start. Use an image or tag that publishes linux/arm64.`,
        code: 'image_unsupported_arch',
      });
    }
    if (meta && meta.suggestedPort) detectedPort = meta.suggestedPort;
    if (!meta) {
      const access = await require('../services/imageMetaService').probeAccess(hasTag ? parts.slice(0, -1).join(':') : parts.join(':'), req.body.docker_tag || (hasTag ? parts[parts.length - 1] : 'latest'));
      if (access === 'not_found_or_private') {
        return res.status(422).json({
          error: `Image '${docker_image}' was not found, or it is private. Only public images work right now. Check the name and tag, for example louislam/uptime-kuma:1.`,
          code: 'image_not_found',
        });
      }
    }
  }
  // Docker images MUST have a concrete port: it feeds the generated compose (expose), the
  // Coolify URL suffix (which container port Traefik routes to) and the app row. A null
  // port (registry inspection failed) leaves Traefik routing to port 80 → 502/503.
  const effectivePort = parseInt(port, 10) || detectedPort || (detected && detected.port) || (build.is_static ? 80 : (source_type === 'docker' ? 3000 : null));

  const domain = hosting.appSubdomain(slug);

  // ── COMPOSE DETECTION ──────────────────────────────────────────────────────
  // If the user provides a docker-compose.yml content (or we detect one from the repo manifest),
  // use Coolify's /services API to deploy the full multi-container stack. This is how Render works:
  // it reads the compose file and creates each service automatically. No manual DATABASE_URL needed.
  const composeYaml = req.body.compose_yaml || req.body.docker_compose_yaml || null;
  const isCompose = !!composeYaml;

  let appRow;
  try {
    const ins = await db.query(
      `INSERT INTO hosting_apps (user_id, name, slug, node_id, source_type, git_repo, git_branch,
         framework, is_static, build_pack, install_command, build_command, start_command, publish_directory,
         base_directory, port, ram_limit_mb, status, domain, env_vars, docker_image)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,'provisioning',$18,$19,$20)
       ON CONFLICT (user_id, slug) DO UPDATE SET status='provisioning', updated_at=NOW(), last_error=NULL,
         install_command=EXCLUDED.install_command, build_command=EXCLUDED.build_command, start_command=EXCLUDED.start_command,
         publish_directory=EXCLUDED.publish_directory, base_directory=EXCLUDED.base_directory, port=EXCLUDED.port,
         build_pack=EXCLUDED.build_pack, git_repo=EXCLUDED.git_repo, git_branch=EXCLUDED.git_branch, docker_image=EXCLUDED.docker_image
       RETURNING *`,
      [userId, name || slug, slug, node.id, source_type, git_repo || null, git_branch || 'main',
       framework || null, build.is_static, build.build_pack,
       (install_command || '').trim() || (detected && detected.install_command) || null,
       (build_command || '').trim() || (detected && detected.build_command) || build.build_command || null,
       (start_command || '').trim() || (detected && detected.start_command) || null,
       normDir(publish_directory) || normDir(build.publish_directory) || (build.is_static ? '/' : null),
       normDir(base_directory),
       effectivePort,
       ram, domain, JSON.stringify(env || {}), docker_image || null]
    );
    appRow = ins.rows[0];
  } catch (e) {
    if (e.code === '23505') return res.status(409).json({ error: 'You already have an app with this name' });
    if (e.code === '42P01') return res.status(503).json({ error: 'Hosting not migrated yet. Run scripts/migrate-hosting.sql.' });
    return sendError(res, e, 'hostingRoutes');
  }

  // Provision on Coolify.
  try {
    // Split docker_image into name + tag (e.g. "nginx:latest" → name="nginx", tag="latest")
    const dockerParts = (docker_image || '').split(':');
    const dockerName = dockerParts[0] || docker_image;
    const dockerTag = req.body.docker_tag || dockerParts[1] || 'latest';
    // ENV FIRST, THEN START: the container must have its environment on its very first start. Before, the app was
    // created with instant_deploy and env was set afterwards, so the first run never had it: apps that need a
    // database (Postiz: "Environment variable not found: DATABASE_URL") crashed, and the subdomain showed Bad Gateway.
    let startEnv = { ...(env || {}) };
    try { startEnv = { ...(await require('../services/secretsService').resolveEnvForApp(userId, appRow.id)), ...startEnv }; } catch { /* store optional */ }
    const appSpec = { ...appRow, ram_limit_mb: ram, port: appRow.port || port, docker_image: dockerName, docker_tag: dockerTag, deferDeploy: true };
    // Docker images that need a database (requires_db) or carry a hand-written platform_config
    // are deployed as a native docker-compose stack (app + db on one internal network) —
    // Docker runs the compose; we don't build our own dependency provisioning.
    let dockerComposeYaml = null;
    let dockerComposeEnv = null;
    let marketplaceYaml = null;
    let marketplacePort = null;
    if (source_type === 'docker' && !composeYaml) {
      // strip :tag on lookup — user input "postiz:latest" must match the marketplace row "postiz"
      const mp = await db.query(
        `SELECT requires_db, db_type, platform_config, default_port, default_ram_mb FROM marketplace_apps WHERE docker_image = $1 OR docker_image = $2 OR docker_image = $3 LIMIT 1`,
        [dockerName, String(dockerName || '').split('/').pop(), String(dockerName || '').replace(/:[^:/]+$/, '')]
      ).catch(() => ({ rows: [] }));
      const mk = mp.rows[0];
      // GENERAL default: docker images deploy as compose (app + postgres) unless the
      // marketplace explicitly marks requires_db=false AND has no platform_config. An
      // unrecognized image (Postiz, etc.) therefore always gets a companion database.
      // A marketplace app that declares a minimum RAM must NOT be accepted below it —
      // accepting a 512MB postiz guarantees an OOM crash-loop ("keeps crashing on
      // startup"). Refuse loudly with the real number instead.
      if (mk && mk.default_ram_mb && ram < mk.default_ram_mb) {
        return res.status(400).json({ error: `${mk.slug || 'This app'} needs at least ${mk.default_ram_mb}MB of RAM to run. You selected ${ram}MB — it will crash-loop below its minimum.`, code: 'ram_below_marketplace_minimum', minimum_ram_mb: mk.default_ram_mb });
      }
      // Compose (app + database) only when the marketplace entry says the app needs a database, or ships its own
      // compose config. Any other image runs as ONE container through the deploy pipeline (logs, stability, HTTPS check).
      // An app that turns out to need a database is caught by the auto-heal (crash on DB connect → add one).
      const needsDb = !!(mk && (mk.requires_db === true || mk.platform_config));
      if (needsDb) {
        if (mk && mk.requires_db !== true && mk.platform_config) {
          // platform_config (text column) holds a JSON compose config — JSON is valid
          // YAML for docker compose. Parse {content} wrappers away; keep it as a JSON string.
          let pc = mk.platform_config;
          if (typeof pc === 'string') { try { pc = JSON.parse(pc); } catch { /* already raw */ } }
          if (pc && typeof pc === 'object' && pc.content) pc = pc.content;
          marketplaceYaml = (pc && typeof pc === 'object') ? JSON.stringify(pc) : String(pc || '');
          marketplacePort = mk.default_port || parseInt(port, 10) || 3000;
        } else {
          const built = await hosting.buildDockerCompose({
            image: dockerName, tag: dockerTag, port: appRow.port || effectivePort || 3000,
            env: startEnv, dbType: (mk && mk.db_type) || 'postgres',
            dbName: (slug || 'app').replace(/[^a-z0-9]/gi, '_').slice(0, 32) || 'app',
            dbPass: require('crypto').randomBytes(16).toString('hex'),
            slug, node,
          });
          dockerComposeYaml = built.yaml;
          dockerComposeEnv = built.env;
        }
        await db.query(`UPDATE hosting_apps SET build_pack='compose' WHERE id=$1`, [appRow.id]).catch(() => {});
      }
    }
    let created;
    // ── MARKETPLACE PLATFORM_CONFIG PATH ───────────────────────────────────────
    // A marketplace platform_config is a full multi-service compose config whose ROUTING
    // lives in a compose overlay file — the generic createComposeStack path would
    // discard it (no traefik labels in the config itself). deployCustomStack is the
    // one true path: writes the config verbatim + gx-routing.yml overlay + gx-env.yml
    // + pre-pull with retry + stabilize + public verify.
    if (marketplaceYaml) {
      const uuid = 'gx-' + slug;
      await db.query(`UPDATE hosting_apps SET build_pack='compose', coolify_app_uuid=$2, status='building', last_deploy_at=NOW(), port=$3 WHERE id=$1`,
        [appRow.id, uuid, marketplacePort]).catch(() => {});
      await db.query(`UPDATE hosting_deployments SET status='cancelled', phase='Superseded', completed_at=NOW() WHERE app_id=$1 AND status IN ('queued','building')`, [appRow.id]).catch(() => {});
      await db.query(`INSERT INTO hosting_deployments (app_id, status, phase, trigger) VALUES ($1,'building','Initializing','marketplace')`, [appRow.id]).catch(() => {});
      await scheduler.commitRam(node.id, ram);
      const customEnv = { ...startEnv, FRONTEND_URL: `https://${slug}.${process.env.HOSTING_DOMAIN || 'genofx.app'}`, NEXT_PUBLIC_BACKEND_URL: `https://${slug}.${process.env.HOSTING_DOMAIN || 'genofx.app'}/api`, BACKEND_INTERNAL_URL: 'http://localhost:3000' };
      require('../services/hosting/composeStack').deployCustomStack(node, {
        subdomain: slug, yaml: marketplaceYaml, port: marketplacePort, ramMb: ram, env: customEnv,
      }).catch((e) => { log.warn('[hosting] marketplace custom stack deploy failed', { slug, error: e.message.slice(0, 150) }); });
      log.info('[hosting] marketplace custom stack deploying', { slug, uuid, port: marketplacePort });
      return res.status(201).json({ app: { ...appRow, coolify_app_uuid: uuid, status: 'building', is_compose: true }, url: `https://${slug}.${process.env.HOSTING_DOMAIN || 'genofx.app'}`, marketplace: true });
    }
    // ── COMPOSE STACK PATH ──────────────────────────────────────────────────────
    if ((isCompose && composeYaml) || dockerComposeYaml) {
      // Build the compose YAML from the user-provided content, detected manifest, or
      // auto-generated app+database compose for a docker image that needs a DB.
      const yamlContent = composeYaml || dockerComposeYaml;
      // Re-deploy: remove the previous resource so we never leave two stacks on one domain.
      await hosting.deleteHostingResource({ coolify_url: node.coolify_url, coolify_token: node.coolify_token }, appRow.coolify_app_uuid);
      const stack = await hosting.createComposeStack(nodeFrom({ ...appRow, ...nodeFrom({...appRow, coolify_url: node.coolify_url, coolify_token: node.coolify_token }) }), {
        name: appRow.name, slug, domain,
        projectUuid: node.coolify_project_uuid, envUuid: node.coolify_env_uuid, serverUuid: node.coolify_server_uuid,
        composeYaml: yamlContent, port: appRow.port || effectivePort || 0, serviceName: 'app',
      });
      // Start env injection: user env + secrets + the GENERATED DATABASE_URL/PG* (Coolify
      // does not reliably apply a compose `environment:` block to running containers).
      const startEnvForCompose = { ...(env || {}) };
      try { Object.assign(startEnvForCompose, await require('../services/secretsService').resolveEnvForApp(userId, appRow.id)); } catch {}
      if (dockerComposeEnv) Object.assign(startEnvForCompose, dockerComposeEnv);
      if (Object.keys(startEnvForCompose).length) await hosting.setComposeEnvs(nodeFrom({ coolify_url: node.coolify_url, coolify_token: node.coolify_token }), stack.stack_uuid, startEnvForCompose).catch(e => log.warn('[hosting] compose setEnvs failed', { error: e.message }));
      const startResult = hosting.startComposeStack(nodeFrom({ coolify_url: node.coolify_url, coolify_token: node.coolify_token }), stack.stack_uuid).catch((e) => { log.warn('[hosting] compose start failed', { error: e.message }); return null; }).catch(e => ({ err: e.message }));
      await db.query(`UPDATE hosting_apps SET coolify_app_uuid=$2, status='building', last_deploy_at=NOW() WHERE id=$1`, [appRow.id, stack.stack_uuid]);
      await db.query(`UPDATE hosting_deployments SET status='cancelled', phase='Superseded', completed_at=NOW() WHERE app_id=$1 AND status IN ('queued','building')`, [appRow.id]).catch(() => {});
      await db.query(`INSERT INTO hosting_deployments (app_id, status, phase, trigger) VALUES ($1,'building','Initializing','compose')`, [appRow.id]);
      await scheduler.commitRam(node.id, ram);
      log.info('[hosting] compose stack created', { slug, stack_uuid: stack.stack_uuid, start: startResult });
      return res.status(201).json({ app: { ...appRow, coolify_app_uuid: stack.stack_uuid, status: 'building', is_compose: true }, url: `https://${domain}`, compose_note: 'Multi-service stack deploying. All services share an internal network — DATABASE_URL is set automatically within the compose network.' });
    }

    if (source_type === 'docker') {
      // Deploy a public Docker image (marketplace apps + "host any image").
      created = await hosting.createDockerApp(node, appSpec);
    } else if (source_type === 'private_repo') {
      if (!private_key) return res.status(400).json({ error: 'private_key (PEM) required for private_repo. Or connect GitHub and use source_type=github.' });
      const key = await hosting.createPrivateKey(node, { name: `genofx-${slug}`, privateKey: private_key });
      created = await hosting.createPrivateApp(node, appSpec, key.uuid);
      await db.query(`UPDATE hosting_apps SET coolify_private_key_uuid=$2 WHERE id=$1`, [appRow.id, key.uuid]);
    } else if (source_type === 'github') {
      // Use the user's stored GitHub OAuth token so PRIVATE repos clone without a deploy key.
      // Public github repos work the same way (token is harmless). Falls back to plain public clone if not connected.
      // private clones use the connection token via the deploy credential file (never in the URL)
      created = await hosting.createPublicApp(node, { ...appSpec, git_repo });
    } else if (source_type === 'gitlab') {
      // Use the user's stored GitLab OAuth token so PRIVATE projects clone without a deploy key.
      // private clones use the connection token via the deploy credential file (never in the URL)
      created = await hosting.createPublicApp(node, { ...appSpec, git_repo });
    } else {
      created = await hosting.createPublicApp(node, appSpec);
    }
    if (Object.keys(startEnv).length && created.uuid) await hosting.setEnvs(node, created.uuid, startEnv).catch((e) => log.warn('[hosting] setEnvs pre-deploy failed', { error: e.message }));
    // Write the uuid onto the row BEFORE deploying (the deploy reads its spec from the row),
    // then fire-and-forget: deployApp stabilizes + verifies (~1-2 min) which must not block
    // the HTTP response past Cloudflare's proxy timeout. Status flows through the DB.
    await db.query(
      `UPDATE hosting_apps SET coolify_app_uuid=$2, status='building', last_deploy_at=NOW() WHERE id=$1`,
      [appRow.id, created.uuid]
    );
    let firstDeploy = null;
    if (created.uuid) firstDeploy = hosting.deployApp(node, created.uuid, { trigger: req.body.trigger || 'create' }).catch((e) => { log.warn('[hosting] first deploy failed', { error: e.message }); return null; });
    await scheduler.commitRam(node.id, ram);
    // createDockerApp/createPublicApp use instant_deploy, so Coolify already queued the
    // first deployment. We deliberately do NOT trigger another one (that returns a phantom
    // uuid). The reconciler links this row to the real Coolify deployment by time.
    try { require('../services/analyticsEngine').logDeploy(appRow.id, userId, 'hosting', 'in_progress'); } catch {}
    res.status(201).json({ app: { ...appRow, coolify_app_uuid: created.uuid, status: 'building' }, url: `https://${domain}` });
  } catch (e) {
    const errMsg = e && e.message ? e.message : String(e);
    await db.query(`UPDATE hosting_apps SET status='failed', last_error=$2 WHERE id=$1`, [appRow.id, errMsg]).catch(() => {});
    log.error('[hosting] provision failed', { error: errMsg, slug });
    res.status(422).json({ error: `Provisioning failed: ${errMsg}`, code: 'provision_failed' });
  }
});

// helper: load an owned app + its node
async function loadApp(userId, id) {
  const r = await db.query(
    `SELECT a.*, n.coolify_url, n.coolify_token, n.region FROM hosting_apps a
     LEFT JOIN hosting_nodes n ON n.id=a.node_id WHERE a.id=$1 AND a.user_id=$2`,
    [id, userId]
  );
  const app = r.rows[0] || null;
  // Direct-Docker apps have no Coolify UUID. Their container is gx-<slug> (the Docker engine addresses it by that name),
  // so every action route can use one identifier for both kinds of app.
  if (app && !app.coolify_app_uuid && app.slug) app.coolify_app_uuid = `gx-${app.slug}`;
  return app;
}
function nodeFrom(app) { return { coolify_url: app.coolify_url, coolify_token: app.coolify_token }; }

// ─── GET /api/hosting/apps/:id ───────────────────────────────────────────────
router.get('/apps/:id', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  try {
    const app = await loadApp(userId, req.params.id);
    if (!app) return res.status(404).json({ error: 'App not found' });
    // Reconcile live status against Coolify (throttled internally). Never fatal.
    let activity = null;
    let stages = null;
    try {
      const reconciler = require('../services/hostingDeploymentReconciler');
      // Time-boxed: a slow/overloaded build host must never make this endpoint hang (a hung
      // request surfaces in the UI as a failure). The background sweep finishes the work.
      const result = await Promise.race([
        reconciler.reconcileApp(app),
        new Promise((resolve) => setTimeout(() => resolve(null), 5000)),
      ]);
      if (result) { app.status = result.status || app.status; activity = result.activity; stages = result.stages || null; }
    } catch (e) { log.warn('[hosting] reconcile-on-read failed', { error: e.message }); }
    // If the reconcile timed out / returned nothing, serve the persisted timeline so the
    // progress bar never blinks out.
    if (!stages) {
      try {
        const pr = await db.query(`SELECT phase, stages FROM hosting_deployments WHERE app_id=$1 ORDER BY created_at DESC LIMIT 1`, [app.id]);
        if (pr.rows[0]) { stages = pr.rows[0].stages; activity = activity || pr.rows[0].phase; }
      } catch { /* ignore */ }
    }
    const { coolify_token, coolify_url, ...safe } = app; // never leak node creds
    res.json({ app: { ...safe, current_activity: activity, current_stages: stages }, url: `https://${app.domain}` });
  } catch (e) { sendError(res, e, 'hostingRoutes'); }
});

// ─── GET /api/hosting/regions — the regions an app can be placed in, with availability ─────────────────
router.get('/regions', requireAuth, async (req, res) => {
  try {
    const { REGIONS } = require('../config/hostingRegions');
    const r = await db.query(`SELECT region, COUNT(*)::int AS nodes, SUM(ram_total_mb - ram_committed_mb)::int AS free_mb FROM hosting_nodes WHERE status='active' GROUP BY region`);
    const live = new Map(r.rows.map((x) => [x.region, x]));
    res.json({ regions: REGIONS.map((g) => ({ ...g, available: true, ready: live.has(g.code) && live.get(g.code).free_mb > 0 })) });
  } catch (e) { res.status(500).json({ error: 'Could not load regions' }); }
});

// ─── POST /api/hosting/apps/:id/deploy — redeploy ────────────────────────────
router.post('/apps/:id/deploy', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  try {
    const app = await loadApp(userId, req.params.id);
    if (!app || !app.coolify_app_uuid) return res.status(404).json({ error: 'App not found' });
    if (app.build_pack === 'compose') {
      // Compose stacks: "redeploy" = restart the service (no per-app Coolify deploy records).
      await hosting._coolify(nodeFrom(app), 'POST', `/services/${app.coolify_app_uuid}/restart`).catch(e => { throw new Error(e.message); });
      await db.query(`UPDATE hosting_apps SET status='building', last_deploy_at=NOW(), status_checked_at=NULL, last_error=NULL WHERE id=$1`, [app.id]);
      await db.query(`INSERT INTO hosting_deployments (app_id, status, phase, trigger) VALUES ($1,'building','Initializing','manual')`, [app.id]).catch(() => {});
      return res.json({ ok: true, status: 'building' });
    }
    // Fire-and-forget: the deploy stabilizes + verifies (~1-2 min) in the background;
    // status/progress flow through the DB and the reconciler.
    await db.query(`UPDATE hosting_deployments SET status='cancelled', phase='Superseded', completed_at=NOW() WHERE app_id=$1 AND status IN ('queued','building')`, [app.id]).catch(() => {});
    await db.query(`UPDATE hosting_apps SET status='building', last_deploy_at=NOW(), status_checked_at=NULL, last_error=NULL WHERE id=$1`, [app.id]);
    await db.query(`INSERT INTO hosting_deployments (app_id, status, phase, trigger) VALUES ($1,'building','Initializing','manual')`, [app.id]);
    hosting.deployApp(nodeFrom(app), app.coolify_app_uuid, { rebuild: true }).catch((e) => { log.warn('[hosting] manual redeploy failed', { error: e.message }); });
    res.json({ ok: true, status: 'building' });
  } catch (e) { res.status(502).json({ error: e.message }); }
});

// ─── PATCH /api/hosting/apps/:id/settings — change port / commands / memory, then redeploy ───
// This is how a user fixes "Bad Gateway" (wrong port), a bad start command, or out-of-memory
// without deleting and recreating the app.
// ─── POST /api/hosting/apps/:id/add-database — one-click: provision Postgres, inject env, redeploy ─
// This is the fix for "the app needs a database" crash loops (Umami, Postiz, Rails, Django, …).
router.post('/apps/:id/add-database', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  try {
    const app = await loadApp(userId, req.params.id);
    if (!app || !app.coolify_app_uuid) return res.status(404).json({ error: 'App not found' });
    if (!app.docker_image) return res.status(400).json({ error: 'Only Docker image apps can add a database. Git apps should use a docker-compose.yml in their repo.' });
    const existing = typeof app.env_vars === 'string' ? (() => { try { return JSON.parse(app.env_vars); } catch { return {}; } })() : (app.env_vars || {});
    if (existing.DATABASE_URL) return res.status(409).json({ error: 'This app already has a database configured (DATABASE_URL is set).' });

    const node = (await db.query(`SELECT * FROM hosting_nodes WHERE id=$1`, [app.node_id])).rows[0];
    if (!node) return res.status(404).json({ error: 'Hosting node not found' });

    // Replace the single container with a native docker-compose stack (app + postgres on
    // one internal network). No shared-postgres, no SSH, no docker-exec.
    const dbName = (app.slug || 'app').replace(/[^a-z0-9]/gi, '_').slice(0, 32) || 'app';
    const dbPass = require('crypto').randomBytes(16).toString('hex');
    const composeYaml = await hosting.buildDockerCompose({
      image: app.docker_image, tag: 'latest', port: app.port || 3000,
      env: existing, dbType: 'postgres', dbName, dbPass, slug: app.slug, node,
    });

    if (app.coolify_app_uuid) {
      await hosting.deleteApp(nodeFrom(app), app.coolify_app_uuid).catch(e => log.warn('[hosting] delete old app failed', { error: e.message }));
    }
    const stack = await hosting.createComposeStack(nodeFrom(app), {
      name: app.name, slug: app.slug, domain: app.domain,
      projectUuid: node.coolify_project_uuid, envUuid: node.coolify_env_uuid, serverUuid: node.coolify_server_uuid,
      composeYaml, port: app.port || 0, serviceName: 'app',
    });
    await hosting.startComposeStack(nodeFrom(app), stack.stack_uuid).catch(e => log.warn('[hosting] compose start failed', { error: e.message }));

    await db.query(`UPDATE hosting_apps SET coolify_app_uuid=$2, build_pack='compose', status='building', health=NULL, last_error=NULL, env_vars=$3, last_deploy_at=NOW(), updated_at=NOW() WHERE id=$1`, [app.id, stack.stack_uuid, JSON.stringify(existing)]);
    await db.query(`UPDATE hosting_deployments SET status='cancelled', phase='Superseded', completed_at=NOW() WHERE app_id=$1 AND status IN ('queued','building')`, [app.id]).catch(() => {});
    await db.query(`INSERT INTO hosting_deployments (app_id, status, phase, trigger) VALUES ($1,'building','Initializing','add-database')`, [app.id]);
    res.json({ ok: true, status: 'building', coolify_app_uuid: stack.stack_uuid });
  } catch (e) { log.error('[hosting] add-database failed', { error: e.message }); res.status(502).json({ error: `Could not add a database: ${e.message}` }); }
});

// ─── POST /api/hosting/apps/:id/upgrade-to-compose — convert single-image app to a compose stack ─
// When a Docker image app crashes with "needs database", this endpoint:
//  1. Reads the app's current image
//  2. Builds a docker-compose.yml with the app + postgres
//  3. Deletes the old single-container app
//  4. Creates a full compose stack where the DB URL is handled by the internal network
// This is how Render handles "add database to this service" — we do the same.
router.post('/apps/:id/upgrade-to-compose', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  try {
    const app = await loadApp(userId, req.params.id);
    if (!app) return res.status(404).json({ error: 'App not found' });
    if (!app.docker_image) return res.status(400).json({ error: 'Only Docker image apps can be upgraded to compose. Git apps should use a docker-compose.yml in their repo.' });

    const existing = typeof app.env_vars === 'string' ? (() => { try { return JSON.parse(app.env_vars); } catch { return {}; } })() : (app.env_vars || {});
    if (existing.DATABASE_URL) return res.status(409).json({ error: 'This app already has DATABASE_URL configured. Add it directly to the env instead.' });

    // Build a compose YAML that includes the app's docker image + a postgres service
    // The DB credentials are injected into the app automatically via the compose internal network
    const dbName = (app.slug || 'app').replace(/[^a-z0-9]/gi, '_').slice(0, 32);
    const dbUser = 'app_user';
    const dbPass = require('crypto').randomBytes(16).toString('hex');
    const dbHost = 'db';  // internal compose network hostname
    const databaseUrl = `postgresql://${dbUser}:${dbPass}@${dbHost}:5432/${dbName}`;
    const mongoUrl = `mongodb://app_user:${dbPass}@${dbHost}:27017/${dbName}`;

    // Additional env vars the user wants to inject
    const extraEnv = req.body.extra_env || {};

    const appEnv = Object.entries({ ...existing, ...extraEnv, DATABASE_URL: databaseUrl, DB_URL: databaseUrl, POSTGRES_URL: databaseUrl, DATABASE_PRISMA_URL: databaseUrl })
      .map(([k,v]) => '      ' + k + ': "' + String(v).replace(/"/g, '\\"') + '"')
      .join('\n');

    const appEnvForCompose = { ...existing, ...extraEnv, DATABASE_URL: databaseUrl, DB_URL: databaseUrl, POSTGRES_URL: databaseUrl, DATABASE_PRISMA_URL: databaseUrl };
    const composeYaml = await hosting.buildDockerCompose({
      image: app.docker_image, tag: 'latest', port: app.port || 3000,
      env: appEnvForCompose, dbType: 'postgres', dbName, dbUser, dbPass, slug: app.slug, node,
    });

    const node = (await db.query(`SELECT * FROM hosting_nodes WHERE id=$1`, [app.node_id])).rows[0];
    if (!node) return res.status(404).json({ error: 'Hosting node not found' });

    // Delete the old single-container app from Coolify (we're replacing it)
    if (app.coolify_app_uuid) {
      await hosting.deleteApp({ coolify_url: node.coolify_url, coolify_token: node.coolify_token }, app.coolify_app_uuid).catch(e => log.warn('[hosting] delete old app failed', { error: e.message }));
    }

    // Create the compose stack
    const stack = await hosting.createComposeStack({ coolify_url: node.coolify_url, coolify_token: node.coolify_token }, {
      name: app.name, slug: app.slug, domain: app.domain,
      projectUuid: node.coolify_project_uuid, envUuid: node.coolify_env_uuid, serverUuid: node.coolify_server_uuid,
      composeYaml, port: app.port || 0, serviceName: 'app',
    });

    await hosting.startComposeStack({ coolify_url: node.coolify_url, coolify_token: node.coolify_token }, stack.stack_uuid).catch(e => log.warn('[hosting] compose start failed', { error: e.message }));

    // Update our DB row to point to the new stack UUID
    const newEnv = { ...existing, ...extraEnv, DATABASE_URL: databaseUrl, DB_URL: databaseUrl, POSTGRES_URL: databaseUrl, DATABASE_PRISMA_URL: databaseUrl };
    await db.query(`UPDATE hosting_apps SET coolify_app_uuid=$2, status='building', health=NULL, last_error=NULL, env_vars=$3, last_deploy_at=NOW(), updated_at=NOW() WHERE id=$1`, [app.id, stack.stack_uuid, JSON.stringify(newEnv)]);
    await db.query(`UPDATE hosting_deployments SET status='cancelled', phase='Superseded', completed_at=NOW() WHERE app_id=$1 AND status IN ('queued','building')`, [app.id]).catch(() => {});
    await db.query(`INSERT INTO hosting_deployments (app_id, status, phase, trigger) VALUES ($1,'building','Initializing','upgrade-to-compose')`, [app.id]);

    log.info('[hosting] upgraded to compose', { appId: app.id, slug: app.slug, stack_uuid: stack.stack_uuid });
    res.json({
      ok: true, stack_uuid: stack.stack_uuid, status: 'building',
      message: 'Upgraded to a full compose stack. Your app + PostgreSQL are now on the same internal network. DATABASE_URL is pre-configured.',
      database_url_preview: databaseUrl.replace(dbPass, '***'),
    });
  } catch (e) { log.error('[hosting] upgrade-to-compose failed', { error: e.message }); res.status(502).json({ error: e.message }); }
});

router.patch('/apps/:id/settings', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  try {
    const app = await loadApp(userId, req.params.id);
    if (!app || !app.coolify_app_uuid) return res.status(404).json({ error: 'App not found' });
    const b = req.body || {};
    const coolifyBody = {}; const sets = []; const vals = [app.id];
    const add = (col, v) => { vals.push(v); sets.push(`${col}=$${vals.length}`); };

    if (b.port !== undefined) {
      const p = parseInt(b.port, 10);
      if (!p || p < 1 || p > 65535) return res.status(400).json({ error: 'port must be 1-65535' });
      coolifyBody.ports_exposes = String(p); add('port', p);
    }
    for (const k of ['install_command', 'build_command', 'start_command']) {
      if (b[k] !== undefined) { const v = String(b[k] || '').trim(); coolifyBody[k] = v; add(k, v || null); }
    }
    for (const k of ['publish_directory', 'base_directory']) {
      if (b[k] !== undefined) { const v = normDir(b[k]); if (v) coolifyBody[k] = v; add(k, v); }
    }
    let ramDelta = 0, newRam = null, moveNeeded = false;
    if (b.ram_limit_mb !== undefined) {
      newRam = Math.min(Math.max(parseInt(b.ram_limit_mb, 10) || 0, 128), 2048);
      if (newRam !== app.ram_limit_mb) {
        ramDelta = newRam - app.ram_limit_mb;
        if (ramDelta > 0) {
          // the node must have the memory for the larger limit (its committed RAM is what the scheduler places against)
          const nodeRow = (await db.query(`SELECT ram_total_mb - ram_committed_mb AS free_mb FROM hosting_nodes WHERE id=$1`, [app.node_id])).rows[0];
          if (nodeRow && Number(nodeRow.free_mb) < ramDelta) {
            // Compose stacks stay on their node (not moved yet). Docker and git apps move to a node with room.
            if (app.build_pack === 'compose') return res.status(409).json({ error: `Not enough memory free on this app's node for ${newRam}MB right now. Try a smaller size or redeploy later.`, code: 'no_capacity_node' });
            moveNeeded = true;
          }
          const { canAffordHosting } = require('../services/creditService');
          const afford = await canAffordHosting(userId, newRam, 1);
          if (!afford.ok) return res.status(402).json({ error: `Insufficient credits for ${newRam}MB ($${(afford.cost_cents / 100).toFixed(2)}/month).`, code: 'insufficient_credits' });
        }
        coolifyBody.limits_memory = `${newRam}M`; add('ram_limit_mb', newRam);
      }
    }
    if (!sets.length) return res.status(400).json({ error: 'No settings to change' });

    // a RAM change: bill this account up to now at the OLD size, so the new price applies only from this moment
    if (ramDelta !== 0) await require('../services/hostingMeteringService').runMetering({ onlyUsers: [String(userId)] }).catch((e) => log.warn('[hosting] metering before resize failed', { error: e.message }));

    if (moveNeeded) {
      // No room on this node for the bigger size: move the app to a node in the same region that has room.
      const toNode = await scheduler.pickNode(newRam, undefined, app.region || undefined).catch(() => null);
      if (!toNode) return res.status(503).json({ error: `No node with room for ${newRam}MB in ${app.region || 'this region'} right now. A node is starting there: try again in about 5 minutes.`, code: 'no_capacity_region' });
      delete coolifyBody.limits_memory;
      if (Object.keys(coolifyBody).length) await hosting.updateApp(nodeFrom(app), app.coolify_app_uuid, coolifyBody);
      require('../services/hostingMove').moveApp({ app, toNode, newRam, sets, vals })
        .catch((e) => log.error('[hosting] move failed', { slug: app.slug, error: e.message }));
      return res.status(202).json({ ok: true, status: 'moving', ram_limit_mb: newRam, node_region: toNode.region });
    }

    await hosting.updateApp(nodeFrom(app), app.coolify_app_uuid, coolifyBody);
    if (ramDelta > 0) await scheduler.commitRam(app.node_id, ramDelta).catch(() => {});
    else if (ramDelta < 0) await scheduler.releaseRam(app.node_id, -ramDelta).catch(() => {});

    // Redeploy so the proxy/container pick the change up; reset health so it is re-evaluated fresh.
    // Fire-and-forget: deployApp stabilizes + verifies (~1-2 min); status flows via the DB.
    await db.query(`UPDATE hosting_apps SET ${sets.join(', ')}, status='building', health=NULL, last_error=NULL, last_deploy_at=NOW(), status_checked_at=NULL, updated_at=NOW() WHERE id=$1`, vals);
    await db.query(`UPDATE hosting_deployments SET status='cancelled', phase='Superseded', completed_at=NOW() WHERE app_id=$1 AND status IN ('queued','building')`, [app.id]).catch(() => {});
    hosting.deployApp(nodeFrom(app), app.coolify_app_uuid, { rebuild: true }).catch((e) => { log.warn('[hosting] settings redeploy failed', { error: e.message }); });
    await db.query(`INSERT INTO hosting_deployments (app_id, status, phase, trigger) VALUES ($1,'building','Initializing','settings')`, [app.id]);
    res.json({ ok: true, status: 'building' });
  } catch (e) { res.status(502).json({ error: e.message }); }
});

// ─── POST /api/hosting/apps/:id/private-key — attach a deploy key + provision ─
// For a private_repo app registered without a key (status awaiting_key or provisioning):
// create the Coolify private key, create the private app, and kick a build.
router.post('/apps/:id/private-key', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  const { private_key } = req.body;
  if (!private_key) return res.status(400).json({ error: 'private_key (PEM) required' });
  try {
    const app = await loadApp(userId, req.params.id);
    if (!app) return res.status(404).json({ error: 'App not found' });
    if (app.source_type !== 'private_repo') return res.status(400).json({ error: 'App is not a private-repo deployment' });
    if (app.coolify_app_uuid) return res.status(409).json({ error: 'App already provisioned. Use /deploy to redeploy.' });
    // loadApp joins only url+token; createPrivateApp needs project/server/env uuids too.
    const n = await db.query(`SELECT * FROM hosting_nodes WHERE id=$1`, [app.node_id]);
    const node = { ...(n.rows[0] || {}), coolify_url: app.coolify_url, coolify_token: app.coolify_token };
    const key = await hosting.createPrivateKey(node, { name: `genofx-${app.slug}`, privateKey: private_key });
    const created = await hosting.createPrivateApp(node, { ...app, ram_limit_mb: app.ram_limit_mb }, key.uuid);
    await scheduler.commitRam(app.node_id, app.ram_limit_mb).catch(() => {});
    await db.query(
      `UPDATE hosting_apps SET coolify_private_key_uuid=$2, coolify_app_uuid=$3, status='building', last_deploy_at=NOW() WHERE id=$1`,
      [app.id, key.uuid, created.uuid]
    );
    await db.query(`INSERT INTO hosting_deployments (app_id, status, trigger) VALUES ($1,'building','manual')`, [app.id]);
    res.status(201).json({ ok: true, status: 'building', url: `https://${app.domain}` });
  } catch (e) { res.status(502).json({ error: `Provisioning failed: ${e.message}` }); }
});

// ─── sleep / wake (scale-to-zero) ────────────────────────────────────────────
router.post('/apps/:id/sleep', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  try {
    const app = await loadApp(userId, req.params.id);
    if (!app || !app.coolify_app_uuid) return res.status(404).json({ error: 'App not found' });
    if (app.build_pack === 'compose') await hosting.stopComposeStack(nodeFrom(app), app.coolify_app_uuid);
    else await hosting.stopApp(nodeFrom(app), app.coolify_app_uuid);
    await db.query(`UPDATE hosting_apps SET status='sleeping', sleeps_at=NOW() WHERE id=$1`, [app.id]);
    await scheduler.releaseRam(app.node_id, app.ram_limit_mb); // freed while asleep
    res.json({ ok: true, status: 'sleeping' });
  } catch (e) { res.status(502).json({ error: e.message }); }
});
router.post('/apps/:id/wake', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  try {
    const app = await loadApp(userId, req.params.id);
    if (!app || !app.coolify_app_uuid) return res.status(404).json({ error: 'App not found' });
    // Resuming costs credits: require enough for a few hours so it isn't instantly re-paused.
    const bal = await require('../services/creditService').getBalance(userId);
    const minCents = Math.max(1, Math.ceil(require('../services/hostingMeteringService').hourlyCents(app.ram_limit_mb) * 3));
    if (bal < minCents) return res.status(402).json({ error: `Not enough credits to resume this app (needs at least $${(minCents / 100).toFixed(2)}). Add credits and try again.`, code: 'insufficient_credits' });
    if (app.build_pack === 'compose') await hosting.startComposeStack(nodeFrom(app), app.coolify_app_uuid);
    else await hosting.startApp(nodeFrom(app), app.coolify_app_uuid);
    await scheduler.commitRam(app.node_id, app.ram_limit_mb);
    await db.query(`UPDATE hosting_apps SET status='running', sleeps_at=NULL WHERE id=$1`, [app.id]);
    res.json({ ok: true, status: 'running' });
  } catch (e) { res.status(502).json({ error: e.message }); }
});

// ─── GET /api/hosting/apps/:id/logs (proxied) ────────────────────────────────
router.get('/apps/:id/logs', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  try {
    const app = await loadApp(userId, req.params.id);
    if (!app || !app.coolify_app_uuid) return res.status(404).json({ error: 'App not found' });
    let logs;
    if (app.build_pack === 'compose') {
      // Compose stacks: logs live under the service's application container.
      const appsInSvc = await hosting._coolify(nodeFrom(app), 'GET', `/services/${app.coolify_app_uuid}/applications`).catch(() => []);
      const list = Array.isArray(appsInSvc) ? appsInSvc : [];
      const appInSvc = list.find(a => a.name === 'app') || list[0];
      if (!appInSvc) return res.json({ logs: [] });
      logs = await hosting._coolify(nodeFrom(app), 'GET', `/services/${app.coolify_app_uuid}/applications/${appInSvc.uuid}/logs?lines=${parseInt(req.query.lines || 200, 10)}`).catch(() => ({}));
    } else {
      logs = await hosting.getLogs(nodeFrom(app), app.coolify_app_uuid, parseInt(req.query.lines || 200, 10));
    }
    res.json({ logs: logs?.logs || logs || [] });
  } catch (e) { res.status(502).json({ error: e.message }); }
});

// ─── GET /api/hosting/apps/:id/deployments ───────────────────────────────────
router.get('/apps/:id/deployments', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  try {
    const own = await db.query(`SELECT id FROM hosting_apps WHERE id=$1 AND user_id=$2`, [req.params.id, userId]);
    if (!own.rows[0]) return res.status(404).json({ error: 'App not found' });
    const r = await db.query(
      `SELECT id, status, phase, stages, commit_sha, commit_message, commit_author, deployed_by, trigger, build_seconds, error, created_at, completed_at,
              (logs IS NOT NULL AND logs != '') AS has_logs
       FROM hosting_deployments WHERE app_id=$1 ORDER BY created_at DESC LIMIT 20`, [req.params.id]);
    res.json({ deployments: r.rows });
  } catch (e) { res.json({ deployments: [] }); }
});

// ─── GET /api/hosting/apps/:id/deployments/:depId/logs — build logs for one deploy ─
router.get('/apps/:id/deployments/:depId/logs', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  try {
    const app = await loadApp(userId, req.params.id);
    if (!app) return res.status(404).json({ error: 'App not found' });
    // Reconcile first so an in-flight deployment's logs are fresh.
    try { await require('../services/hostingDeploymentReconciler').reconcileApp(app, { force: true }); } catch {}
    const r = await db.query(
      `SELECT status, phase, stages, logs, error, build_seconds, created_at FROM hosting_deployments WHERE id=$1 AND app_id=$2`,
      [req.params.depId, req.params.id]);
    if (!r.rows[0]) return res.status(404).json({ error: 'Deployment not found' });
    const d = r.rows[0];
    res.json({ status: d.status, phase: d.phase, stages: d.stages, logs: d.logs || '', error: d.error, build_seconds: d.build_seconds, created_at: d.created_at });
  } catch (e) { res.status(502).json({ error: e.message }); }
});

// ─── GET/PUT /api/hosting/apps/:id/env ───────────────────────────────────────
router.get('/apps/:id/env', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  const app = await loadApp(userId, req.params.id);
  if (!app) return res.status(404).json({ error: 'App not found' });
  res.json({ env: app.env_vars || {} });
});
router.put('/apps/:id/env', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  const { env } = req.body;
  if (!env || typeof env !== 'object') return res.status(400).json({ error: 'env object required' });
  try {
    const app = await loadApp(userId, req.params.id);
    if (!app || !app.coolify_app_uuid) return res.status(404).json({ error: 'App not found' });
    await hosting.setEnvs(nodeFrom(app), app.coolify_app_uuid, env);
    await db.query(`UPDATE hosting_apps SET env_vars=$2, updated_at=NOW() WHERE id=$1`, [app.id, JSON.stringify(env)]);
    res.json({ ok: true });
  } catch (e) { res.status(502).json({ error: e.message }); }
});

// ─── custom domains (reuse Pages CNAME pattern) ──────────────────────────────
router.get('/apps/:id/domains', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  const app = await loadApp(userId, req.params.id);
  if (!app) return res.status(404).json({ error: 'App not found' });
  const domains = app.custom_domain ? [{ domain: app.custom_domain, status: 'active' }] : [];
  res.json({ domains, default_domain: app.domain, cname_target: app.domain });
});
router.post('/apps/:id/domains', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  const { domain } = req.body;
  if (!domain) return res.status(400).json({ error: 'domain required' });
  try {
    const app = await loadApp(userId, req.params.id);
    if (!app || !app.coolify_app_uuid) return res.status(404).json({ error: 'App not found' });
    // Point Coolify's app domain at the custom domain (LE TLS auto).
    await hosting._coolify(nodeFrom(app), 'PATCH', `/applications/${app.coolify_app_uuid}`, {
      domains: `https://${domain}`,
    }).catch((e) => { throw new Error(`Coolify domain update failed: ${e.message}`); });
    await db.query(`UPDATE hosting_apps SET custom_domain=$2, updated_at=NOW() WHERE id=$1`, [app.id, domain]);
    res.json({ domain, cname_target: app.domain, instructions: `Point a CNAME from ${domain} to ${app.domain}` });
  } catch (e) { res.status(502).json({ error: e.message }); }
});

// ─── DELETE /api/hosting/apps/:id ────────────────────────────────────────────
router.delete('/apps/:id', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  try {
    const app = await loadApp(userId, req.params.id);
    if (!app) return res.status(404).json({ error: 'App not found' });
    if (app.coolify_app_uuid) {
      // Compose stacks are SERVICE resources; single images are applications. Delete whichever exists.
      if (app.build_pack === 'compose') {
        await hosting.deleteComposeStack(nodeFrom(app), app.coolify_app_uuid, { deleteVolumes: true }).catch((e) => log.warn('[hosting] coolify service delete failed', { error: e.message }));
      }
      await hosting.deleteApp(nodeFrom(app), app.coolify_app_uuid).catch((e) => log.warn('[hosting] coolify delete failed', { error: e.message }));
    }
    if (app.node_id && app.status !== 'sleeping') await scheduler.releaseRam(app.node_id, app.ram_limit_mb).catch(() => {});
    // FULL purge. Before: status='deleted' kept the row with its deployments, logs, health, env (incl. connection
    // strings) - and redeploying the same name hit ON CONFLICT (user_id, slug) and resurrected all of it.
    // Child rows (deployments, usage, secrets, network bindings, billing records) cascade. Charges stay in the
    // credit ledger (credit_transactions), which is not tied to the app row.
    await purgeAppRow(userId, app.id);
    await require('../services/hostingDns').deleteAppRecord(app.slug).catch((e) => log.warn('[hosting] app DNS record not removed', { slug: app.slug, error: e.message }));
    res.json({ deleted: true, purged: true });
  } catch (e) { sendError(res, e, 'hostingRoutes'); }
});

/** Remove an app and EVERYTHING tied to it (FK cascades) + references in builder projects. */
async function purgeAppRow(userId, appId) {
  // a dedicated node is freed by the app's removal; the sweep then terminates it once empty
  await db.query(`UPDATE hosting_nodes SET dedicated_app_id=NULL WHERE dedicated_app_id=$1`, [appId]).catch(() => {});
  await db.query(`DELETE FROM hosting_apps WHERE id=$1 AND user_id=$2`, [appId, userId]);
  await db.query(
    `UPDATE ai_projects SET resources = COALESCE((SELECT jsonb_agg(e) FROM jsonb_array_elements(resources) e WHERE NOT (e->>'type'='hosting' AND e->>'id'=$2)), '[]'::jsonb)
      WHERE user_id::text=$1 AND resources @> jsonb_build_array(jsonb_build_object('type','hosting','id',$2::text))`, [String(userId), String(appId)]).catch(() => {});
}
router.purgeAppRow = purgeAppRow;

// ─── GET /api/hosting/meter — usage + credits for the UI ─────────────────────
router.get('/meter', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  try {
    const apps = await db.query(
      `SELECT count(*) FILTER (WHERE status='running') running,
              count(*) FILTER (WHERE status='sleeping') sleeping,
              count(*) FILTER (WHERE status NOT IN ('deleted')) total
       FROM hosting_apps WHERE user_id=$1 AND status!='deleted'`, [userId]);
    let balanceCents = 0;
    try { balanceCents = await require('../services/creditService').getBalance(userId); } catch {}
    res.json({
      running: parseInt(apps.rows[0].running || 0),
      sleeping: parseInt(apps.rows[0].sleeping || 0),
      total: parseInt(apps.rows[0].total || 0),
      balance_usd: (balanceCents / 100).toFixed(2),
      price_per_app_usd: '4.00',      // 400 credits = $4.00 / 256MB-month (matches creditService METER_RATES.hosting_ram)
      price_per_app_credits: 500,
    });
  } catch (e) {
    if (e.code === '42P01') return res.json({ running: 0, sleeping: 0, total: 0, balance_usd: '0.00', price_per_app_credits: 500 });
    sendError(res, e, 'hostingRoutes');
  }
});

// ═══ Node Registration (callback from bootstrap script) ══════════════════════
router.post('/nodes/register', async (req, res) => {
  try {
    const provisioner = require('../services/hostingProvisioner');
    const result = await provisioner.registerNodeCallback(req.body);
    res.json({ ok: true, node: result });
  } catch (e) {
    const status = e.status || 500;
    res.status(status).json({ error: e.message });
  }
});

// ═══ Manual node registration (admin/CMS) ════════════════════════════════════
router.post('/nodes', requireAuth, async (req, res) => {
  // Only admins can manually register nodes
  try {
    if (!req.user.isAdmin && !req.user.admin) {
      return res.status(403).json({ error: 'Admin required' });
    }
    const provisioner = require('../services/hostingProvisioner');
    const result = await provisioner.registerNodeCallback(req.body);
    res.status(201).json({ ok: true, node: result });
  } catch (e) {
    res.status(e.status || 500).json({ error: e.message });
  }
});

// ═══ Fleet status (admin) ══════════════════════════════════════════════════════
router.get('/nodes', requireAuth, async (req, res) => {
  try {
    if (!req.user.isAdmin && !req.user.admin) {
      return res.status(403).json({ error: 'Admin required' });
    }
    const r = await db.query(
      `SELECT id, name, provider, region, status, ram_total_mb, ram_committed_mb, created_at, updated_at
       FROM hosting_nodes ORDER BY created_at DESC`
    );
    res.json({ nodes: r.rows });
  } catch (e) {
    sendError(res, e, 'hostingRoutes');
  }
});

// ─── Snapshots: a saved copy of an app's container, stored in R2 (billed at the storage rate) ──
const snapshotsSvc = require('../services/hostingSnapshots');
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SNAP_COLS = 'id, app_id, name, slug, image, port, ram_mb, region, status, size_bytes, error, created_at';

router.get('/snapshots', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  try {
    const r = await db.query(`SELECT ${SNAP_COLS} FROM hosting_snapshots WHERE user_id=$1 ORDER BY created_at DESC`, [String(userId)]);
    res.json({ snapshots: r.rows });
  } catch (e) { sendError(res, e, 'hostingRoutes'); }
});

router.get('/apps/:id/snapshots', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  try {
    const app = await loadApp(userId, req.params.id);
    if (!app) return res.status(404).json({ error: 'App not found' });
    const r = await db.query(`SELECT ${SNAP_COLS} FROM hosting_snapshots WHERE user_id=$1 AND app_id=$2 ORDER BY created_at DESC`, [String(userId), app.id]);
    res.json({ snapshots: r.rows });
  } catch (e) { sendError(res, e, 'hostingRoutes'); }
});

// Snapshot an app now. Runs in the background; the row shows status creating → ready (or failed).
router.post('/apps/:id/snapshots', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  try {
    const app = await loadApp(userId, req.params.id);
    if (!app) return res.status(404).json({ error: 'App not found' });
    if (!app.node_id) return res.status(409).json({ error: 'This app is not on a node yet.', code: 'no_node' });
    if (app.build_pack === 'compose') return res.status(400).json({ error: 'Snapshots of compose stacks are not supported yet.', code: 'compose_unsupported' });
    const busy = (await db.query(`SELECT COUNT(*)::int AS c FROM hosting_snapshots WHERE app_id=$1 AND status IN ('creating','ready')`, [app.id])).rows[0].c;
    if (busy >= 10) return res.status(409).json({ error: 'This app already has 10 snapshots. Delete one first.', code: 'snapshot_limit' });
    const node = (await db.query('SELECT * FROM hosting_nodes WHERE id=$1', [app.node_id])).rows[0];
    if (!node) return res.status(409).json({ error: 'The app node is gone.', code: 'no_node' });
    const snap = await snapshotsSvc.createSnapshot({ userId, app, node, name: String(req.body?.name || '').trim().slice(0, 80) || null });
    res.status(202).json({ snapshot: snap });
  } catch (e) { sendError(res, e, 'hostingRoutes'); }
});

router.delete('/snapshots/:sid', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  if (!UUID_RE.test(req.params.sid)) return res.status(404).json({ error: 'Snapshot not found' });
  try {
    const snap = (await db.query('SELECT * FROM hosting_snapshots WHERE id=$1 AND user_id=$2', [req.params.sid, String(userId)])).rows[0];
    if (!snap) return res.status(404).json({ error: 'Snapshot not found' });
    if (snap.status === 'creating') return res.status(409).json({ error: 'The snapshot is still being made.', code: 'snapshot_busy' });
    await snapshotsSvc.deleteSnapshot(snap);
    res.json({ deleted: true });
  } catch (e) { sendError(res, e, 'hostingRoutes'); }
});

// Deploy a snapshot as a new app: the image is loaded onto a node in the chosen region, then deployed.
router.post('/snapshots/:sid/deploy', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  if (!UUID_RE.test(req.params.sid)) return res.status(404).json({ error: 'Snapshot not found' });
  try {
    const snap = (await db.query('SELECT * FROM hosting_snapshots WHERE id=$1 AND user_id=$2', [req.params.sid, String(userId)])).rows[0];
    if (!snap) return res.status(404).json({ error: 'Snapshot not found' });
    if (snap.status !== 'ready') return res.status(409).json({ error: 'The snapshot is not ready.', code: 'snapshot_not_ready' });
    const ram = Math.min(Math.max(parseInt(req.body?.ram_limit_mb || snap.ram_mb || 256, 10) || 256, 128), 2048);
    const regionIn = req.body?.region ? String(req.body.region) : (snap.region || null);
    if (regionIn && !require('../config/hostingRegions').isKnownRegion(regionIn)) return res.status(400).json({ error: 'Unknown region', code: 'unknown_region' });
    const lim = await require('../services/itemLimitService').check(userId, 'hosting');
    if (!lim.allowed) return res.status(403).json({ error: `You've used all ${lim.total} hosted-app slot(s).`, code: 'item_limit_reached' });
    const afford = await require('../services/creditService').canAffordHosting(userId, ram, 1);
    if (!afford.ok) return res.status(402).json({ error: `Insufficient credits for ${ram}MB.`, code: 'insufficient_credits' });
    const node = await scheduler.pickNode(ram, undefined, regionIn || undefined).catch(() => null);
    if (!node) {
      const rn = regionIn ? require('../config/hostingRegions').regionOf(regionIn) : null;
      return res.status(503).json({ error: `No capacity in ${rn ? rn.name : 'this region'} right now. A server is starting there: try again in about 5 minutes.`, code: 'no_capacity_region' });
    }
    const base = slugify(String(req.body?.name || snap.slug)) || snap.slug;
    const slug = `${base}-${require('crypto').randomBytes(2).toString('hex')}`;
    res.status(202).json({ ok: true, status: 'restoring', slug, region: node.region });
    (async () => {
      const image = await snapshotsSvc.loadOntoNode(snap, node);
      await hosting.deployFromTemplate({
        userId, subdomain: slug, dockerImage: image, dockerTag: 'latest', framework: 'docker',
        envVars: snap.env_vars || {}, name: String(req.body?.name || snap.name).slice(0, 80), ramLimit: ram,
        port: snap.port || 3000, background: true, nodeRow: node,
      });
    })().catch((e) => log.error('[snapshots] deploy from snapshot failed', { snapshot: snap.id, error: e.message }));
  } catch (e) { sendError(res, e, 'hostingRoutes'); }
});

module.exports = router;
// Exposed for the AI agent tools + tests.
module.exports._helpers = { slugify, inferBuild };
