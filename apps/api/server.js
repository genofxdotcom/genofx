/**
 * GenOfX Backend Server
 * 
 * CRASH-PROOF: All route/service imports wrapped in safeRequire.
 * Missing modules log a warning and return a stub — server never crashes.
 * 
 * Last Updated: April 29, 2026
 */

const { log } = require('./utils/logger');
log.info('Server initialization started');
require('dotenv').config();

// Pull runtime secrets from the Cloudflare Secrets Store bridge BEFORE any module that
// reads process.env at load time (config/db.js builds its pool from RDS_* immediately).
// Synchronous + failsafe: if the bridge is unreachable we continue on whatever .env has.
// Local .env values win (overwrite:false), so this only FILLS what the box doesn't hold.
try { require('./config/secretsBridge').loadSecretsSync(); }
catch (e) { console.warn('[secretsBridge] sync loader error (continuing on existing env):', e.message); }

// Load credentials manager early
try { require('./config/credentialsManager'); } catch (e) { console.warn('credentialsManager not available:', e.message); }

const express = require('express');
const http = require('http');
let cors, bodyParser, morgan, helmet, rateLimit;
try { cors = require('cors'); } catch(e) { console.warn('cors not installed'); cors = () => (req,res,next) => next(); }
try { bodyParser = require('body-parser'); } catch(e) { console.warn('body-parser not installed'); bodyParser = { json: () => (req,res,next) => next(), urlencoded: () => (req,res,next) => next() }; }
try { morgan = require('morgan'); } catch(e) { console.warn('morgan not installed'); morgan = () => (req,res,next) => next(); }
try { helmet = require('helmet'); } catch(e) { console.warn('helmet not installed'); helmet = () => (req,res,next) => next(); }
try { rateLimit = require('express-rate-limit'); } catch(e) { console.warn('express-rate-limit not installed'); rateLimit = () => (req,res,next) => next(); }

// ============================================
// SAFE REQUIRE — never crashes on missing module
// ============================================
const _failedModules = [];
function safeRequire(path, label) {
  try { return require(path); }
  catch (e) {
    const msg = `[SKIP] ${label || path}: ${e.message}`;
    console.warn(msg);
    _failedModules.push(label || path);
    return null;
  }
}

// Stub router for missing route modules
function stubRouter(label) {
  const r = express.Router();
  r.use((req, res, next) => {
    // Add CORS headers to stub responses
    res.header('Access-Control-Allow-Origin', req.get('origin') || '*');
    res.header('Access-Control-Allow-Credentials', 'true');
    res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    res.header('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With, x-access-token, x-workspace-id, x-session-id, x-cms-admin-key, x-console-user-email');
    
    if (req.method === 'OPTIONS') {
      return res.sendStatus(204);
    }
    
    res.status(503).json({ error: 'Service unavailable', module: label });
  });
  return r;
}

// Safe route loader: require or stub
function safeRoute(path, label) {
  const mod = safeRequire(path, label);
  if (!mod) return stubRouter(label);
  // Some route files export a router, some export a function
  if (typeof mod === 'function') return mod;
  if (mod.router) return mod.router;
  return mod;
}

// ============================================
// APP SETUP
// ============================================
const app = express();
const httpServer = http.createServer(app);
const isProduction = process.env.NODE_ENV === 'production';
const PORT = process.env.PORT || 5000;

app.set('trust proxy', 1);

// Socket.IO — disabled for Workers compatibility (use SSE instead)
let io = null;
app.set('io', null);

// Helmet
// Helmet — skip for /run/ and /api/stream/ (proxied webapp content has its own CSP)
app.use((req, res, next) => {
  if (req.path.startsWith('/run/') || req.path.startsWith('/api/stream/')) {
    return next();
  }
  helmet({
    contentSecurityPolicy: {
      directives: {
        'default-src': ["'self'"],
        'script-src': ["'self'", "'unsafe-inline'", 'https://challenges.cloudflare.com', 'https://static.cloudflareinsights.com'],
        'style-src': ["'self'", "'unsafe-inline'", 'https://challenges.cloudflare.com'],
        'img-src': ["'self'", 'data:', 'https:'],
        'font-src': ["'self'", 'data:'],
        'connect-src': ["'self'", 'https://api.genofx.com', 'https://challenges.cloudflare.com'],
        'frame-ancestors': ["'self'", 'https://dash.genofx.com', 'https://genofx.com'],
      },
    },
    // Force HTTPS for a year incl. subdomains (encryption in transit, clickjacking/sniffing safe).
    hsts: { maxAge: 31536000, includeSubDomains: true, preload: true },
    frameguard: false,
  })(req, res, next);
});

// ============================================
// ============================================
// CORS — Express sets headers, nginx strips & replaces them
// ============================================
const staticAllowedOrigins = [
  process.env.FRONTEND_URL,
  'https://dash.genofx.com',
  'https://genofx.com',
  'https://www.genofx.com',
  'https://apps.genofx.com',
  'https://ads.genofx.com',
  'https://docs.genofx.com',
  'https://blog.genofx.com',
  'https://cms-corp.genofx.com',
  'https://cms.genofx.workers.dev',
  'https://service.genofx.com',
  'https://api.genofx.com',
  'https://test-api.genofx.com',
  'http://localhost:3000',
  'http://localhost:3001',
  'http://localhost:5173',
  'http://localhost:5174',
  process.env.DEV_MACHINE_IP ? `http://${process.env.DEV_MACHINE_IP}:3000` : null,
  process.env.DEV_MACHINE_IP ? `http://${process.env.DEV_MACHINE_IP}:5173` : null,
].filter(Boolean);

const envOrigins = (process.env.CORS_ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
const allowedOrigins = [...new Set([...staticAllowedOrigins, ...envOrigins])];

app.use(cors({
  origin: (origin, cb) => {
    if (!origin) return cb(null, true);
    if (/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin)) return cb(null, true);
    if (/^https:\/\/.+\.genofx-dash\.pages\.dev$/.test(origin)) return cb(null, true); // CF Pages previews (test env)
    // Always allow first-party genofx origins regardless of env-var drift.
    // Prevents "random" CORS failures when FRONTEND_URL / CORS_ALLOWED_ORIGINS
    // change or empty out between deploys on Lightsail.
    if (/^https:\/\/([a-z0-9-]+\.)*genofx\.(com|page|app)$/.test(origin)) return cb(null, true);
    // Admin Console + other first-party workers (console.genofx.workers.dev, etc.)
    if (/^https:\/\/[a-z0-9-]+\.genofx\.workers\.dev$/.test(origin)) return cb(null, true);
    if (allowedOrigins.includes(origin)) return cb(null, true);
    // User-registered custom domains are auto-allowed (cached, refreshed every 60s).
    try { if (require('./services/domainsService').isAllowedOrigin(origin)) return cb(null, true); } catch {}
    cb(null, false);
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  // NOTE: allowedHeaders is deliberately OMITTED. cors@2.8.5 mirrors the request's
  // Access-Control-Request-Headers when the option is unset — so a new custom header
  // (x-genofx-act-as, or anything we add later) can NEVER break CORS again. (Setting it
  // to `true` emits NO allow-headers header at all — verified locally — and a fixed list
  // is how x-genofx-act-as broke every dashboard request in the first place.)
  // Safety: the ORIGIN allowlist above stays strict; only header NAMES are mirrored.
  maxAge: 600,
  optionsSuccessStatus: 204,
}));

// Polar webhook — must be BEFORE bodyParser.json() since it needs raw body
app.use('/api/billing/webhooks', safeRoute('./routes/polarWebhookRoutes', 'polarWebhook'));
// Deploy on push: GitHub's receiver. Before the JSON parser: the HMAC signature covers the raw body.
{
  const gad = safeRequire('./routes/gitAutoDeployRoutes', 'gitAutoDeploy');
  if (gad && gad.receiver) app.use('/api/git-deploy', gad.receiver);
}

app.use(bodyParser.json({ limit: '10mb' }));
app.use(bodyParser.urlencoded({ limit: '10mb', extended: true }));
app.use(morgan('combined'));

// Analytics Engine — request logging + error tracking
try {
  const ae = require('./services/analyticsEngine');
  app.use(ae.requestLogger());
  // Error tracker added at the end (after routes)
} catch (e) { console.warn('analyticsEngine:', e.message); }

// ─── System email endpoint (for health check worker, no user auth) ───────────
app.post('/api/email/system-send', async (req, res) => {
  const systemKey = req.headers['x-system-key'];
  if (systemKey !== 'genofx-healthcheck-internal') {
    return res.status(401).json({ error: 'Invalid system key' });
  }
  const { from, to, subject, body_html } = req.body;
  if (!to || !subject) return res.status(400).json({ error: 'to and subject required' });
  try {
    const { sendMail } = require('./services/mailer');
    await sendMail({ to, subject, html: body_html, fromEmail: from || 'noreply@genofx.com' });
    res.json({ sent: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// ============================================
// SESSION — Stateless (JWT-only auth, no Redis/sessions needed for Workers)
// ============================================
// Auth is handled via Bearer tokens in Authorization header.
// No session store needed.

// Rate limiter (global). Signed-in requests get their OWN bucket keyed by a hash of the bearer token:
// a dashboard page fans out ~13 API calls, so a per-IP cap locked out real users and everyone behind a
// shared (mobile/office NAT) IP. Anonymous traffic stays IP-keyed with a tighter cap.
const _rlCrypto = require('crypto');
const { ipKeyGenerator } = require('express-rate-limit');
app.use(rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: (req) => (req.headers.authorization ? 3000 : 300),
  keyGenerator: (req) => (req.headers.authorization
    ? 'tok:' + _rlCrypto.createHash('sha256').update(String(req.headers.authorization)).digest('hex').slice(0, 24)
    : 'ip:' + ipKeyGenerator(req.ip)),
  standardHeaders: true, legacyHeaders: false,
}));

// Strict per-IP limiter for authentication (brute-force / credential-stuffing defense).
// Tighter than the global cap: 20 auth attempts / 15 min per IP. Skips successful requests
// so a legit user logging in repeatedly isn't locked out, only repeated failures count.
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, max: 20, standardHeaders: true, legacyHeaders: false,
  skipSuccessfulRequests: true,
  message: { error: 'Too many attempts. Please wait a few minutes and try again.' },
});

// Optional middleware (won't crash if missing)
// shadow-write capture removed: it wrote to a shadow_writes table that was never created (flush error every 2 s)

const abuseDetection = safeRequire('./middleware/abuseDetection', 'abuseDetection');
if (abuseDetection && abuseDetection.checkAccountLock) {
  app.use('/api', abuseDetection.checkAccountLock());
}

const authReadiness = safeRequire('./middleware/authReadinessMiddleware', 'authReadinessMiddleware');
const appCorsMw = safeRequire('./middleware/appCorsMiddleware', 'appCorsMiddleware');
const appRateMw = safeRequire('./middleware/appRateLimitMiddleware', 'appRateLimitMiddleware');
const appPermMw = safeRequire('./middleware/appPermissionMiddleware', 'appPermissionMiddleware');
if (appCorsMw) app.use('/api', appCorsMw);
if (appRateMw) app.use('/api', appRateMw);
if (appPermMw) app.use('/api', appPermMw);

// Request logging
app.use((req, res, next) => {
  log.http(`${req.method} ${req.originalUrl}`, { ip: req.ip });
  next();
});

// ============================================
// ROUTES — only active, working routes
// ============================================
const authMw = authReadiness || ((req, res, next) => next());

// Auth & Profile
app.use('/api/auth', authLimiter, authMw, safeRoute('./routes/auth', 'auth'));
app.use('/api/profile', safeRoute('./routes/profile', 'profile'));
app.use('/api/avatar', safeRoute('./routes/avatarProxy', 'avatarProxy'));
app.use('/api/media/file', safeRoute('./routes/mediaProxy', 'mediaProxy'));

// Files & Drive (R2 file manager)
app.use('/api/files', safeRoute('./routes/files', 'files'));
app.use('/api/files', safeRoute('./routes/filesRoutes', 'filesManager'));
app.use('/api/drive', safeRoute('./routes/driveRoutes', 'drive'));

// S3-Compatible Storage API (share.genofx.com)
app.use('/api/storage/s3', safeRoute('./routes/bucketApiKeyRoutes', 'bucketKeys'));
app.use('/share', safeRoute('./routes/s3StorageRoutes', 's3Storage'));

// Frames (user pages)
app.use('/api/frames', safeRoute('./routes/frames', 'frames'));

// Workspaces
app.use('/api/workspaces', safeRoute('./routes/workspaces', 'workspaces'));

// Messages & Notifications
app.use('/api/messages', safeRoute('./routes/messages', 'messages'));
app.use('/api/notifications', safeRoute('./routes/notifications', 'notifications'));

// Community routes removed — community feature deprecated

// Software / Cloud OS (DEPRECATED — replaced by GenofX Services)
// Stub endpoints to prevent 404s from old frontend code
app.get('/api/software/sessions', (req, res) => res.json({ sessions: [] }));
app.get('/api/software/catalog', (req, res) => res.json({ apps: [] }));

// ─── Discontinued feature stubs (prevent frontend 404s) ─────────────────────
// (marketplace is a REAL feature now — see routes/marketplaceRoutes.js mounted below)
app.all('/api/installed-apps', (req, res) => res.json({ apps: [] }));
app.all('/api/installed-apps/*', (req, res) => res.json({ ok: true }));
app.all('/api/apps/custom', (req, res) => res.json({ apps: [] }));
app.all('/api/apps/custom/*', (req, res) => res.json({ ok: true }));
app.all('/api/dataflow', (req, res) => res.json({ flows: [], cards: [] }));
app.all('/api/dataflow/*', (req, res) => res.json({ flows: [], cards: [] }));
app.all('/api/ads/*', (req, res) => res.json({ ok: true }));
app.all('/api/database/*', (req, res) => res.json({ collections: [] }));
app.all('/api/cosmos/*', (req, res) => res.json({ sessions: [] }));

// ─── GenofX Services ─────────────────────────────────────────────────────────
app.use('/api/github', safeRoute('./routes/githubIntegrationRoutes', 'github'));
app.use('/api/gitlab', safeRoute('./routes/gitlabIntegrationRoutes', 'gitlab'));
app.use('/api/git', safeRoute('./routes/gitReposRoutes', 'git-repos'));
app.use('/api/functions', safeRoute('./routes/functionsRoutes', 'functions'));
app.use('/api/workers', safeRoute('./routes/workersRoutes', 'workers'));
app.use('/api/queues', safeRoute('./routes/queueRoutes', 'queues'));
app.use('/api/workflows', safeRoute('./routes/workflowRoutes', 'workflows'));
app.use('/api/run', safeRoute('./routes/runRoutes', 'run'));
app.use('/api/build', safeRoute('./routes/buildRoutes', 'build'));
app.use('/api/jobs', safeRoute('./routes/jobsRoutes', 'jobs'));
app.use('/api/pages', safeRoute('./routes/pagesRoutes', 'pages'));
app.use('/api/db', safeRoute('./routes/databaseRoutes', 'database'));
app.use('/api/kv', safeRoute('./routes/kvRoutes', 'kv'));
app.use('/api/docs', require('./routes/docsRoutes'));
  app.use('/api/git-build', require('./routes/gitBuildRoutes'));
  app.use('/api/hosting', safeRoute('./routes/hostingRoutes', 'hosting'));
  { const gad = safeRequire('./routes/gitAutoDeployRoutes', 'gitAutoDeploy'); if (gad && gad.router) app.use('/api/git-deploy', gad.router); }
  app.use('/api/usage', safeRoute('./routes/buildUsageRoutes', 'buildUsage'));
app.use('/api/secrets', safeRoute('./routes/secretsRoutes', 'secrets'));
app.use('/api/mcp', safeRoute('./routes/mcpRoutes', 'mcp'));
app.use('/api/marketplace', safeRoute('./routes/marketplaceRoutes', 'marketplace'));
// Branded error pages (apps / functions / pages) — public, static, cacheable.
app.use('/api/errors', safeRoute('./routes/errorPagesRoutes', 'errorPages'));
app.use('/api/domains', safeRoute('./routes/domainsRoutes', 'domains'));
app.use('/api/cost', safeRoute('./routes/costRoutes', 'cost'));
app.use('/api/pages/serve', safeRoute('./routes/pagesServeRoutes', 'pagesServe'));

// Storage status check endpoint (for frontend to show warnings)
app.get('/api/storage/status', (req, res) => {
  try {
    const { authenticateToken } = require('./middleware/auth');
    authenticateToken(req, res, async () => {
      const storageBilling = require('./services/storageBillingService');
      const userId = req.user.sub || req.user.id;
      const allowance = await storageBilling.checkStorageAllowance(userId);
      const storageGB = await storageBilling.getUserStorageGB(userId);
      res.json({ ...allowance, storage_gb: storageGB });
    });
  } catch (e) { res.json({ allowed: true, storage_gb: 0 }); }
});

// Billing
app.use('/api/billing', safeRoute('./routes/billingRoutes', 'billing'));

// Integrations — removed (Composio BYOK discontinued)
app.all('/api/integrations', (req, res) => res.json({ providers: [], connections: [] }));
app.all('/api/integrations/*', (req, res) => res.json({ providers: [], connections: [] }));

// Dashboard Stats
app.use('/api/dashboard', safeRoute('./routes/dashboardStatsRoutes', 'dashboardStats'));

// Search
app.use('/api/search', safeRoute('./routes/search', 'search'));

// Health
app.use('/api/health', safeRoute('./routes/health.js', 'health'));

// Debug (ECS launch diagnostics)
app.use('/api/debug', safeRoute('./routes/debugRoutes', 'debug'));

// Public content & frames
app.use('/api/public', safeRoute('./routes/public', 'publicFrames'));
app.use('/api/content', safeRoute('./routes/publicContentRoutes', 'publicContent'));

// Newsletter & Contact
app.use('/api/contact', safeRoute('./routes/contactRoutes', 'contact'));
app.use('/api/feedback', safeRoute('./routes/feedbackRoutes', 'feedback'));
app.use('/api/newsletter', safeRoute('./routes/newsletterRoutes', 'newsletter'));
app.use('/api/alerts', safeRoute('./routes/alertRoutes', 'alerts'));
app.use('/api/account', safeRoute('./routes/accountSharingRoutes', 'accountSharing'));

// Blog & Changelog
app.use('/api/blog', safeRoute('./routes/blogRoutes', 'blog'));
app.use('/api/changelog', safeRoute('./routes/changelogRoutes', 'changelog'));

// Auth sync (cross-domain)
app.use('/api/auth-sync', safeRoute('./routes/authSyncRoutes', 'authSync'));

// Admin panel (JWT + admin role)
app.use('/api/admin/users', require('./middleware/requireAdmin'), safeRoute('./routes/adminUsersRoutes', 'adminUsers'));
// Advanced Console (360 user view, cross-collection linking, D1 insights) —
// MUST be before the generic /api/admin catch-all collection routes.
// Abuse reports: public intake + admin queue (admin router MUST mount before the /api/admin catch-all)
app.use('/api/abuse', require('./routes/abuseRoutes').publicRouter);
app.use('/api/admin/abuse', require('./routes/abuseRoutes').adminRouter);
app.use('/api/admin/summary', require('./routes/adminSummaryRoutes'));
app.use('/api/admin/platform-metrics', require('./middleware/requireAdmin'), safeRoute('./routes/platformMetricsRoutes', 'platformMetrics'));
app.use('/api/admin/console', safeRoute('./routes/consoleRoutes', 'console'));
app.use('/api/admin', safeRoute('./routes/adminRoutes', 'admin'));

// Office Digital Hub — status / metrics / financials
app.use('/api/status', safeRoute('./routes/statusRoutes', 'status'));

// Diagnostics — node/container debugging
app.use('/api/diag', safeRoute('./routes/diagRoutes', 'diag'));

// Monitoring — real-time metrics + containers + alerts
app.use('/api/monitor', safeRoute('./routes/monitorRoutes', 'monitor'));

// Notion Bridge — formatted CMS data for Notion workspace sync
app.use('/api/notion', safeRoute('./routes/notionRoutes', 'notion'));

// Email + external newsletter data source
// External newsletter (Relaybase) subscriber data source — PUBLIC, guarded by its
// own bearer token (RELAYBASE_DATASOURCE_TOKEN). Must be before any app-JWT routes.
app.use('/api/relaybase', safeRoute('./routes/relaybaseRoutes', 'relaybase'));


// Banners
app.use('/api/banners', safeRoute('./routes/bannerRoutes', 'banners'));

// Debug (TEMPORARY — remove after fixing streaming)
app.use('/api/debug', safeRoute('./routes/debugRoutes', 'debug'));

// Root
app.get('/', (req, res) => {
  if (isProduction) return res.status(403).json({ error: 'Forbidden' });
  return res.send('Backend running');
});

// ============================================
// HEALTH CHECK — always works, shows failed modules
// ============================================
app.get('/api/health/ready', (req, res) => {
  res.json({ status: 'ok', uptime: process.uptime(), failedModules: _failedModules });
});

// ─── Stub endpoints (prevent 404 noise in frontend) ─────────────────────────
app.get('/api/changelog/unseen', (req, res) => res.json({ entries: [] }));
app.post('/api/analytics/batch', (req, res) => res.json({ ok: true }));
app.get('/api/dashboard/stats', async (req, res) => {
  try {
    const db = require('./config/db');
    const userId = req.headers.authorization ? (() => { try { const jwt = require('./config/jwt'); return jwt.verify(req.headers.authorization.replace('Bearer ', '')).sub; } catch { return null; } })() : null;
    if (!userId) return res.json({ compute_used: 0, storage_used: 0, ai_used: 0, functions: 0, sites: 0 });
    const [fns, sites, projects] = await Promise.all([
      db.query(`SELECT count(*) as cnt FROM user_functions WHERE user_id=$1`, [userId]).catch(() => ({ rows: [{ cnt: 0 }] })),
      db.query(`SELECT count(*) as cnt FROM user_sites WHERE user_id=$1`, [userId]).catch(() => ({ rows: [{ cnt: 0 }] })),
      db.query(`SELECT count(*) as cnt FROM ai_projects WHERE user_id=$1`, [userId]).catch(() => ({ rows: [{ cnt: 0 }] })),
    ]);
    res.json({ functions: parseInt(fns.rows[0].cnt), sites: parseInt(sites.rows[0].cnt), ai_projects: parseInt(projects.rows[0].cnt), compute_used: 0, storage_used: 0, ai_used: 0 });
  } catch (e) { res.json({ functions: 0, sites: 0, ai_projects: 0 }); }
});

// 404
app.use((req, res) => res.status(404).json({ error: 'Not found', path: req.originalUrl }));

// Error handler
app.use((err, req, res, next) => {
  log.error('Error', { method: req.method, path: req.originalUrl, error: err.message });
  res.status(err.status || 500).json({ error: isProduction ? 'Internal server error' : err.message });
});

// ============================================
// WEBSOCKET — Disabled (Workers-compatible, io is null)
// ============================================

// ============================================
// UNHANDLED ERRORS
// ============================================
process.on('unhandledRejection', (reason) => {
  log.error('Unhandled rejection', { reason: reason?.message || String(reason) });
});
process.on('uncaughtException', (err) => {
  log.error('Uncaught exception', { error: err.message, stack: err.stack });
  setTimeout(() => process.exit(1), 1000);
});

// Analytics Engine error tracker (last middleware — catches unhandled errors)
try {
  const ae = require('./services/analyticsEngine');
  app.use(ae.errorTracker());
} catch {}

// ============================================
// START SERVER
// ============================================
async function startServer() {
  httpServer.listen(PORT, '0.0.0.0', () => {
    log.info(`Server listening on 0.0.0.0:${PORT}`);
    try { require('./services/platformMetricsService').startSampler(); } catch (e) { log.warn('metrics sampler not started', { error: e.message }); }
    try { require('./services/hostingNodeSweep').startSweep(); } catch (e) { log.warn('empty-machine sweep not started', { error: e.message }); }
    try { require('./services/biSyncService').startSync(); } catch (e) { log.warn('BI sync not started', { error: e.message }); }
    try { require('./services/unifiedBuild').startStuckBuildReaper(); } catch (e) { log.warn('stuck-build reaper not started', { error: e.message }); }
    if (_failedModules.length > 0) {
      log.warn(`${_failedModules.length} modules failed to load: ${_failedModules.join(', ')}`);
    }
  });

  // Background init (non-blocking)
  setImmediate(async () => {
    try {
      const authBoot = safeRequire('./services/authBootstrapService', 'authBootstrap');
      if (authBoot) authBoot.initializeAuthReadiness().catch(() => {});

      const redis = safeRequire('./services/RedisService', 'RedisService');
      if (redis) redis.connect().catch(() => {});

      const userSvc = safeRequire('./services/userService', 'userService');
      if (userSvc && userSvc.initRDSTables) userSvc.initRDSTables().catch(() => {});

      const msgSvc = safeRequire('./services/messageService', 'messageService');
      if (msgSvc && msgSvc.initMessageTables) msgSvc.initMessageTables().catch(() => {});

      const plugSvc = safeRequire('./services/pluginService', 'pluginService');
      if (plugSvc && plugSvc.initPluginTables) plugSvc.initPluginTables().catch(() => {});

      // System tokens — removed (legacy Cloud OS apps)

      // Legacy services removed (DataFlow, polling, calendar, community bot, Cloud OS sessions)
      try {
        const ut = require('./services/usageTrackingService');
        setInterval(async () => { try { await ut.flushToPolar(); } catch (e) {} }, 3600000);
      } catch (e) { console.warn('usageTracking:', e.message); }

      // Storage billing — monthly charge from credits + warning system
      try {
        const storageBilling = require('./services/storageBillingService');
        // DISABLED: legacy 6c/GB scheduler conflicted with the advertised 8c/GB (1GB free) pass in hostingMeteringService.runStorageMetering
        // storageBilling.startScheduler();
      } catch (e) { console.warn('storageBillingService:', e.message); }

      // Queue consumers — deliver pending messages to workers' queue(batch, env) exports.
      // 10s poll, batched per queue (max_batch_size), retry w/ backoff, dead-letter.
      try {
        const queueService = require('./services/queueService');
        const lambdaDeploy = require('./services/lambdaDeployService');
        let dispatching = false;
        setInterval(async () => {
          if (dispatching) return;
          dispatching = true;
          try {
            const queues = await queueService.consumerQueues();
            for (const q of queues) {
              const batch = await queueService.claimBatch(q);
              if (!batch) continue;
              try {
                await lambdaDeploy.invokeFunction(q.consumer_worker_id, { queueBatch: { queue: q.name, messages: batch.messages } });
                await queueService.ackBatch(batch);
              } catch (e) {
                await queueService.retryBatch(batch, e.message).catch(() => {});
              }
            }
          } catch (e) {} finally { dispatching = false; }
        }, 10000);
      } catch (e) { console.warn('queue poller:', e.message); }

      // Sitemap regeneration moved to CF Worker (daily 04:00 UTC via cron trigger)

      // Heartbeat abuse protection — hard cap sessions at 2 hours
      try {
        const db = require('./config/db');
        setInterval(async () => {
          try {
            await db.query(
              `UPDATE software_sessions
               SET status = 'stopped', stopped_at = NOW(), error = 'Max session duration exceeded (2h)'
               WHERE status = 'running'
                 AND started_at < NOW() - INTERVAL '2 hours'`,
            );
          } catch {}
        }, 5 * 60 * 1000); // Check every 5 minutes
        log.info('Heartbeat abuse protection active (2h max session, 5m check)');
      } catch (e) { console.warn('heartbeatProtection:', e.message); }

      // Hosting deployment reconciler — sweep apps stuck in provisioning/building
      // and reconcile their status + build logs against Coolify (every 15s).
      try {
        const reconciler = require('./services/hostingDeploymentReconciler');
        setInterval(async () => {
          try { await reconciler.sweepTransitional(25); } catch {}
        }, 15 * 1000);
        log.info('Hosting deployment reconciler active (every 15s)');
        // Health sweep for LIVE apps: probes the real URL, diagnoses crash loops / 502s, applies safe auto-fixes.
        let healthBusy = false;
        setInterval(async () => {
          if (healthBusy) return; healthBusy = true;
          try { await reconciler.sweepHealth(6); } catch {} finally { healthBusy = false; }
        }, 60 * 1000);
        log.info('Hosting health sweep active (every 60s)');
        // Pay-as-you-go hosting billing: charges running apps per hour from credits (every 5 min).
        const metering = require('./services/hostingMeteringService');
        setInterval(async () => { try { await metering.runMetering(); await metering.runStorageMetering(); await metering.runDbStorageMetering(); } catch (e) { log.warn('metering:', e.message); } }, 5 * 60 * 1000);
        setTimeout(async () => { try { await metering.runMetering(); } catch {} }, 20 * 1000);
        log.info('Hosting metering active (per-hour billing, every 5 min)');
      } catch (e) { console.warn('hostingReconciler:', e.message); }

      // Keep GitHub (8h) / GitLab (2h) user tokens fresh BEFORE they expire, for every consumer.
      try { require('./services/gitTokenSweep').start(); } catch (e) { console.warn('gitTokenSweep:', e.message); }

      // Scheduled app launch runner — every 1 min
      // TODO: migrate to Cloudflare Worker cron trigger (deploy-worker.yml)
      // Scheduled launches — removed (Cloud OS deprecated)

      // Jobs scheduled runner — checks next_run_at every minute
      try {
        const db = require('./config/db');
        const jobExecutor = require('./services/jobExecutor');
        setInterval(async () => {
          try {
            const due = await db.query(
              `SELECT j.*, u.plan as user_plan FROM user_jobs j
               LEFT JOIN users u ON u.id::text = j.user_id OR u.cognito_username = j.user_id
               WHERE j.status = 'idle' AND j.cron IS NOT NULL AND j.next_run_at <= NOW()
               LIMIT 10`
            );
            for (const job of due.rows) {
              const runId = require('uuid').v4();
              await db.query(`INSERT INTO job_runs (id, job_id, user_id, status) VALUES ($1,$2,$3,'running')`, [runId, job.id, job.user_id]);
              await db.query(`UPDATE user_jobs SET status='running', total_runs=total_runs+1, last_run_at=NOW() WHERE id=$1`, [job.id]);
              jobExecutor.executeJob(runId, job.id, job.user_id, job.steps || [], job.state || {}).catch(() => {});
              // Advance next_run_at
              try {
                const parser = require('cron-parser');
                const next = parser.parseExpression(job.cron, { tz: 'UTC' }).next().toISOString();
                await db.query(`UPDATE user_jobs SET next_run_at=$2 WHERE id=$1`, [job.id, next]);
              } catch {}
            }
          } catch (e) { /* silent */ }
        }, 60 * 1000);
        log.info('Jobs scheduled runner active (every 1 min)');
      } catch (e) { console.warn('jobsRunner:', e.message); }

      // Analytics retention + data funnel maintenance (daily at 3 AM UTC)
      try {
        const cron = require('node-cron');
        const retention = require('./services/analyticsRetentionService');
        cron.schedule('0 3 * * *', () => {
          retention.runRetention().catch(e => log.warn('retention:', e.message));
        });
        // Polar meter reporting (daily at 11:55 PM UTC — end of day)
        const polarReporter = require('./services/polarMeterReporter');
        cron.schedule('55 23 * * *', () => {
          polarReporter.reportDailyUsage().catch(e => log.warn('polarReport:', e.message));
        });
        log.info('Analytics retention + Polar reporting crons scheduled');
      } catch (e) { console.warn('retentionCron:', e.message); }

      // Usage alert checker (every hour) — notify users at 80% quota
      try {
        const db = require('./config/db');
        const meterService = require('./services/meterService');
        const emailNotif = require('./services/emailNotificationService');
        const { PLAN_LIMITS } = require('./config/plans');
        setInterval(async () => {
          try {
            // Get all enterprise users
            const users = await db.query(`SELECT id, plan FROM users WHERE plan='enterprise'`);
            for (const user of users.rows) {
              const usage = await meterService.getMonthlyUsage(String(user.id));
              const limits = PLAN_LIMITS.enterprise;
              // Check compute
              if (usage.compute >= limits.compute_monthly * 0.8 && usage.compute < limits.compute_monthly * 0.82) {
                await emailNotif.notifyUsageAlert(String(user.id), 'compute', usage.compute, limits.compute_monthly);
              }
              // Check build minutes
              if (usage.build_minutes >= limits.build_minutes_monthly * 0.8 && usage.build_minutes < limits.build_minutes_monthly * 0.82) {
                await emailNotif.notifyUsageAlert(String(user.id), 'build_minutes', usage.build_minutes, limits.build_minutes_monthly);
              }
            }
          } catch {}
        }, 60 * 60 * 1000);
        log.info('Usage alert checker active (every 1 hour)');
      } catch (e) { console.warn('usageAlerts:', e.message); }

      // ECS overflow auto-scaling monitor
      try {
        const overflow = require('./services/overflowService');
        overflow.start();
      } catch (e) { console.warn('overflowService:', e.message); }

      log.info('Background init complete');
    } catch (e) { log.error('Background init error', { error: e.message }); }
  });
}

// Only start HTTP server when running directly (not as Worker)
if (!process.env.CF_WORKER) {
  startServer();
}

// Export for Worker entry point
module.exports = { app, httpServer };

// Graceful shutdown
process.on('SIGTERM', async () => {
  try { const sw = require('./services/shadowWriteService'); await sw.shutdown(); } catch (e) {}
  process.exit(0);
});
