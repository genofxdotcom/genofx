const FN = require('../config/functionDefaults');
const buildLimit = require('../middleware/buildRateLimit');
const { lockCreates } = require('../middleware/createLock');
const { sendError } = require('../utils/sendError');
/**
 * GenofX Functions — Lambda-based serverless compute
 *
 * POST   /api/functions           — Deploy/create a function
 * GET    /api/functions           — List user's functions
 * GET    /api/functions/:id       — Get function details
 * PATCH  /api/functions/:id       — Update function code/config
 * DELETE /api/functions/:id       — Delete a function
 * POST   /api/functions/:id/invoke — Invoke a function
 * GET    /api/functions/:id/invocations — Get invocation logs
 * POST   /api/functions/:id/upload — Upload files (multi-file deploy)
 *
 * Deploys to AWS Lambda via lambdaDeployService.
 * URL: function.genofx.com/{functionId}
 * Supports genofx.toml config for bindings, timeout, memory.
 */

const express = require('express');
const router = express.Router();


// an id that is not a UUID is not one of ours: 404, never a database error with the SQL text
router.param('id', (req, res, next, id) => (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id) ? next() : res.status(404).json({ error: 'Not found' })));

const { v4: uuidv4 } = require('uuid');
const { requireAuth } = require('../middleware/auth');
const db = require('../config/db');
const { PLAN_LIMITS } = require('../config/plans');
const meter = require('../services/meterService');
const lambdaDeploy = require('../services/lambdaDeployService');
const { log } = require('../utils/logger');

// ─── List functions ──────────────────────────────────────────────────────────
// Cron runs (EventBridge -> Lambda) report here with the owner's service token so they are billed as compute.
router.post('/meter-cron', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  try {
    const fid = req.user.function_id;
    const row = fid ? (await db.query(`SELECT memory_mb FROM user_functions WHERE id=$1`, [fid])).rows[0] : null;
    const out = await require('../services/creditService').meterInvocation(userId, { memoryMb: row && row.memory_mb, durationMs: Number(req.body && req.body.durationMs) || 0 });
    res.json({ metered: true, requests: out.requests.ok, gbs: out.gbs.ok });
  }
  catch (e) { sendError(res, e, 'functions'); }
});

// language and framework of a function (shown as its icon); added on first load, idempotent
db.query('ALTER TABLE user_functions ADD COLUMN IF NOT EXISTS framework TEXT, ADD COLUMN IF NOT EXISTS language TEXT').catch(() => {});

router.get('/', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  try {
    const r = await db.query(
      `SELECT id, name, slug, public_hostname, runtime, framework, language, icon_data, status, invocations, errors, last_invoked_at, cron, lambda_arn, created_at
       FROM user_functions WHERE user_id = $1 ORDER BY created_at DESC`,
      [userId]
    );
    res.json({ functions: r.rows });
  } catch (e) {
    sendError(res, e, 'functions');
  }
});

// ─── Name check for the create form (runs when the user clicks Create, not as they type) ───
// A name you already use would overwrite that function (create is an upsert on the slug), so the form asks first.
const RESERVED_FUNCTION_NAMES = new Set(['api', 'www', 'app', 'admin', 'dash', 'dashboard', 'static', 'assets', 'genofx', 'function', 'functions']);
router.get('/check-name', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  const name = String(req.query.name || '').toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{0,49}$/.test(name)) {
    return res.json({ available: false, reason: 'Use lowercase letters, digits and dashes. Start with a letter or a digit.' });
  }
  if (RESERVED_FUNCTION_NAMES.has(name)) return res.json({ available: false, reason: 'That name is reserved. Pick another.' });
  const mine = await db.query('SELECT id FROM user_functions WHERE user_id = $1 AND slug = $2 LIMIT 1', [userId, name]);
  if (mine.rows[0]) {
    return res.json({ available: false, reason: 'You already have a function with this name. Pick another name, or open that function from the list.' });
  }
  res.json({ available: true });
});

// ─── Get function detail ─────────────────────────────────────────────────────
router.get('/:id', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  try {
    const r = await db.query(
      `SELECT * FROM user_functions WHERE id = $1 AND user_id = $2`, [req.params.id, userId]
    );
    if (!r.rows[0]) return res.status(404).json({ error: 'Function not found' });
    res.json({ function: r.rows[0] });
  } catch (e) {
    sendError(res, e, 'functions');
  }
});

// ─── Deploy/create function ──────────────────────────────────────────────────
router.post('/', requireAuth, lockCreates, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  const { name, slug, runtime, code, envVars, route, cron, memoryMb, timeoutMs, config, gitUrl, branch, rootDir, entryFile } = req.body;

  if (!name || (!code && !gitUrl)) return res.status(400).json({ error: 'name and (code or gitUrl) are required' });

  if (String(name).length > 100) return res.status(400).json({ error: 'The name can be 100 characters at most.' });
  const funcSlug = slug || name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 50);
  if (gitUrl && /github\.com/i.test(gitUrl)) {
    const gh = String(gitUrl).match(/github\.com[/:]([^/]+)\/([^/]+?)(?:\.git)?\/?$/i);
    if (gh) {
      const fd = require('../services/frameworkDetect');
      const chk = await fd.checkGithubRepo(await fd.githubTokenFor(db, userId), gh[1], gh[2], branch || null);
      if (!chk.ok) return res.status(422).json({ error: chk.error });
    }
  }
  if (gitUrl && /gitlab\.com/i.test(gitUrl)) {
    const fd = require('../services/frameworkDetect');
    const glPath = fd.gitlabPathOf(gitUrl);
    if (glPath) {
      const token = await require('../services/unifiedBuild').tokenFor(userId, 'gitlab').catch(() => '');
      const chk = await fd.checkGitlabRepo(token || null, glPath, branch || null);
      if (!chk.ok) return res.status(422).json({ error: chk.error });
    }
  }

  // Check item limit (credit-only, no subscriptions)
  const itemLimit = require('../services/itemLimitService');
  try { await itemLimit.gate(userId, 'functions'); } catch (e) {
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
    // Public hostname ({slug}-{username}.genofx.tech) — kept from the first create
    const hostSvc = require('../services/publicHostname');
const fnUrl = hostSvc.functionUrl;
    const existingHost = await db.query(
      `SELECT public_hostname FROM user_functions WHERE user_id=$1 AND slug=$2`, [userId, funcSlug]
    ).catch(() => ({ rows: [] }));
    const publicHostname = existingHost.rows[0]?.public_hostname || await hostSvc.computePublicHostname(userId, funcSlug);

    // language and framework from the repository (icons in the list); a detection failure never blocks the create
    let detected = null;
    const ghm = gitUrl && String(gitUrl).match(/github\.com[/:]([^/]+)\/([^/]+?)(?:\.git)?\/?$/i);
    if (ghm) {
      const conn = await db.query(`SELECT access_token FROM github_connections WHERE user_id = $1 AND is_active=true ORDER BY is_default DESC, connected_at DESC LIMIT 1`, [userId]).catch(() => ({ rows: [] }));
      if (conn.rows[0]) detected = await require('../services/frameworkDetect').detectFunctionRepo(conn.rows[0].access_token, ghm[1], ghm[2], rootDir).catch(() => null);
    }
    if (!gitUrl) detected = { language: 'javascript', framework: null };

    // Insert/update in DB
    const r = await db.query(
      `INSERT INTO user_functions (user_id, name, slug, runtime, code, env_vars, route, cron, memory_mb, timeout_ms, status, git_url, public_hostname)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'deploying',$11,$12)
       ON CONFLICT (user_id, slug) DO UPDATE SET code=$5, env_vars=$6, cron=$8, memory_mb=$9, timeout_ms=$10, status='deploying', git_url=$11, updated_at=NOW()
       RETURNING *`,
      [userId, name, funcSlug, runtime || 'javascript', code || '', JSON.stringify(envVars || {}), route || null, cron || null, memoryMb || FN.DEFAULT_MEMORY_MB, timeoutMs || FN.DEFAULT_TIMEOUT_MS, gitUrl || null, publicHostname]
    );

    const func = r.rows[0];
    // the form may choose the framework and language; 'auto' (or nothing) keeps what was detected from the repository
    const chosenFw = req.body.framework && !['auto', 'none'].includes(String(req.body.framework)) ? String(req.body.framework) : null;
    const chosenLang = req.body.language && req.body.language !== 'auto' ? String(req.body.language) : null;
    const fw = chosenFw || (detected && detected.framework) || null;
    const lang = chosenLang || (detected && detected.language) || null;
    if (fw || lang) await db.query(`UPDATE user_functions SET framework=$2, language=$3, runtime=CASE WHEN $3='python' THEN 'python' ELSE runtime END WHERE id=$1`, [func.id, fw, lang]).catch(() => {});

    // From a repository (GitHub/GitLab) and no inline code: OUR build service installs its npm dependencies, bundles it
    // into one file and deploys it (unifiedBuild). Before, only the regex-stripped single file was deployed (imports
    // removed => any function with a dependency was broken) and a workflow was committed into the user's repo.
    if (gitUrl && /(github|gitlab)\.com/.test(gitUrl)) {
      await db.query(`UPDATE user_functions SET branch=$2, root_dir=$3, entry_file=$4 WHERE id=$1`, [func.id, branch || 'main', rootDir || null, entryFile || null]).catch(() => {});
      try {
        const out = await require('../services/unifiedBuild').startFunctionBuild(userId, { ...func, branch: branch || 'main', root_dir: rootDir || null, entry_file: entryFile || null });
        return res.status(201).json({ function: { ...func, status: 'building' }, url: fnUrl(func), public_url: hostSvc.publicUrl(func.public_hostname), build: { id: out.build.buildId, logs_url: `/api/build/builds/${out.build.buildId}` } });
      } catch (e) {
        return res.status(201).json({ function: { ...func, status: 'error', last_error: e.message }, url: fnUrl(func), public_url: hostSvc.publicUrl(func.public_hostname), error: e.message });
      }
    }

    // Deploy to Lambda
    try {
      // Generate a long-lived service token for function bindings (not the session token)
      const jwt = require('jsonwebtoken');
      const jwtSecret = require('../utils/requireSecret').getAuthJwtSecret();
      const serviceToken = jwt.sign(
        { sub: userId, scope: 'function_bindings', function_id: func.id, type: 'service' },
        jwtSecret,
        { expiresIn: '365d' }
      );

      // Wrangler-style bindings (D1/KV/R2/queues/service bindings/cron) run on the same runtime as Workers.
      // Plain functions (no binding keys) keep the existing path unchanged.
      const bp = require('../services/bindingProvisioner');
      const wranglerRaw = req.body.wranglerToml || (typeof config === 'string' ? config : null);
      const wranglerCfg = wranglerRaw ? require('../services/wranglerParser').parseWranglerToml(wranglerRaw)
        : (config && typeof config === 'object' ? config : null);
      const useWorkerRuntime = !!(wranglerCfg && bp.hasBindings(wranglerCfg));
      let deployCode = code || '';
      let deployConfig = config || { timeout: FN.timeoutSeconds(null), memory: FN.memoryMb(null) };
      let prepared = null;
      if (useWorkerRuntime) {
        prepared = await bp.prepare(userId, wranglerCfg, func.id);
        deployCode = require('../services/workerRuntime').buildWorkerSource(deployCode, prepared.config);
        const cpuMs = prepared.config.limits && Number(prepared.config.limits.cpu_ms) > 0 ? Number(prepared.config.limits.cpu_ms) : null;
        deployConfig = { timeout: cpuMs ? Math.min(FN.MAX_TIMEOUT_S, Math.max(1, Math.ceil(cpuMs / 1000))) : FN.timeoutSeconds(func.timeout_ms), memory: FN.memoryMb(func.memory_mb) };
        await db.query(`ALTER TABLE user_functions ADD COLUMN IF NOT EXISTS wrangler_config JSONB`).catch(() => {});
        await db.query(`UPDATE user_functions SET wrangler_config=$2 WHERE id=$1`, [func.id, JSON.stringify(prepared.config)]).catch(() => {});
      }

      const deployResult = await lambdaDeploy.deployFunction({
        functionId: func.id,
        userId,
        code: deployCode,
        envVars: envVars || {},
        config: deployConfig,
        userToken: serviceToken,
      });

      // Update with Lambda ARN
      await db.query(
        `UPDATE user_functions SET lambda_arn=$2, status='active', updated_at=NOW() WHERE id=$1`,
        [func.id, deployResult.lambdaArn]
      );
      func.lambda_arn = deployResult.lambdaArn;
      // Cron triggers (wrangler triggers.crons) -> EventBridge rules targeting this function's Lambda
      if (prepared && prepared.config.triggers && Array.isArray(prepared.config.triggers.crons) && prepared.config.triggers.crons.length) {
        await require('../services/workerCrons').syncCrons(userId, { id: func.id, cron_rules: null }, prepared.config.triggers.crons, deployResult.lambdaArn, { table: 'user_functions' }).catch(e => log.warn('[functions] cron sync failed', { fn: func.id, error: e.message }));
      }
      func.status = 'active';

      // Track compute meter
      await meter.record(userId, 'functions', 'storage', Buffer.byteLength(code || '', 'utf8') / (1024 * 1024));

      res.status(201).json({
        function: func,
        url: fnUrl(func),
        public_url: hostSvc.publicUrl(func.public_hostname),
        deploy: deployResult,
      });
    } catch (deployErr) {
      // A binding the user declared wrong (e.g. service to a missing worker) is a request error:
      // reject it and drop the row, do not keep a broken function around.
      if (deployErr.status === 422) {
        await db.query(`DELETE FROM user_functions WHERE id=$1`, [func.id]).catch(() => {});
        return res.status(422).json({ error: deployErr.message });
      }
      log.warn('[Functions] Lambda deploy failed', { error: deployErr.message, functionId: func.id });
      await db.query(`UPDATE user_functions SET status='error', last_error=$2 WHERE id=$1`, [func.id, deployErr.message]);
      func.status = 'error';
      func.last_error = deployErr.message;
      res.status(201).json({
        function: func,
        url: fnUrl(func),
        public_url: hostSvc.publicUrl(func.public_hostname),
        error: deployErr.message,
      });
    }
  } catch (e) {
    if (e.code === '23505') return res.status(409).json({ error: 'A function with this slug already exists' });
    sendError(res, e, 'functions');
  }
});

// ─── Update function ─────────────────────────────────────────────────────────
router.patch('/:id', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  const { name, code, envVars, route, cron, status, memoryMb, timeoutMs } = req.body;
  try {
    const sets = [];
    const vals = [req.params.id, userId];
    let i = 3;
    if (name !== undefined) { sets.push(`name=$${i++}`); vals.push(name); }
    if (code !== undefined) { sets.push(`code=$${i++}`); vals.push(code); }
    if (envVars !== undefined) { sets.push(`env_vars=$${i++}`); vals.push(JSON.stringify(envVars)); }
    if (route !== undefined) { sets.push(`route=$${i++}`); vals.push(route); }
    if (cron !== undefined) { sets.push(`cron=$${i++}`); vals.push(cron); }
    if (status !== undefined) { sets.push(`status=$${i++}`); vals.push(status); }
    if (memoryMb !== undefined) { sets.push(`memory_mb=$${i++}`); vals.push(memoryMb); }
    if (timeoutMs !== undefined) { sets.push(`timeout_ms=$${i++}`); vals.push(timeoutMs); }
    if (sets.length === 0) return res.status(400).json({ error: 'No fields to update' });
    sets.push('updated_at=NOW()');

    const r = await db.query(
      `UPDATE user_functions SET ${sets.join(',')} WHERE id=$1 AND user_id=$2 RETURNING *`, vals
    );
    if (!r.rows[0]) return res.status(404).json({ error: 'Function not found' });

    // Redeploy if code changed
    if (code !== undefined) {
      // Save version before updating
      try {
        await db.query(
          `INSERT INTO function_versions (function_id, user_id, code, version_num, created_at)
           VALUES ($1, $2, $3, (SELECT COALESCE(MAX(version_num),0)+1 FROM function_versions WHERE function_id=$1), NOW())`,
          [req.params.id, userId, r.rows[0].code || '']
        );
      } catch {} // Table may not exist yet, non-fatal

      const jwt = require('jsonwebtoken');
      const jwtSecret = require('../utils/requireSecret').getAuthJwtSecret();
      const serviceToken = jwt.sign(
        { sub: userId, scope: 'function_bindings', function_id: req.params.id, type: 'service' },
        jwtSecret,
        { expiresIn: '365d' }
      );
      try {
        await lambdaDeploy.deployFunction({
          functionId: req.params.id,
          userId,
          code,
          envVars: r.rows[0].env_vars ? JSON.parse(r.rows[0].env_vars) : {},
          config: { timeout: FN.timeoutSeconds(r.rows[0].timeout_ms), memory: FN.memoryMb(r.rows[0].memory_mb) },
          userToken: serviceToken,
        });
        await db.query(`UPDATE user_functions SET status='active' WHERE id=$1`, [req.params.id]);
        r.rows[0].status = 'active';
      } catch (deployErr) {
        await db.query(`UPDATE user_functions SET status='error', last_error=$2 WHERE id=$1`, [req.params.id, deployErr.message]);
        r.rows[0].status = 'error';
      }
    }

    res.json({ function: r.rows[0] });
  } catch (e) {
    sendError(res, e, 'functions');
  }
});

// ─── Delete function ─────────────────────────────────────────────────────────
router.delete('/:id', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  try {
    const r = await db.query(
      `DELETE FROM user_functions WHERE id=$1 AND user_id=$2 RETURNING id, cron_rules`, [req.params.id, userId]
    );
    if (!r.rows[0]) return res.status(404).json({ error: 'Function not found' });

    // Remove this function's EventBridge cron rules (recorded on the row), then the Lambda
    const oldRules = r.rows[0].cron_rules;
    if (oldRules && (Array.isArray(oldRules) ? oldRules.length : true)) {
      await require('../services/workerCrons').syncCrons(userId, { id: req.params.id, cron_rules: oldRules }, [], `genofx-fn-${req.params.id}`, { table: 'user_functions' }).catch(() => {});
    }
    await lambdaDeploy.deleteFunction(req.params.id).catch(() => {});

    res.json({ deleted: true });
  } catch (e) {
    sendError(res, e, 'functions');
  }
});

// ─── POST /api/functions/:id/build: rebuild a git-linked function from its repo (our build service) ──
// Build source per function: 'genofx' (our Fargate builder, default) or 'ci' (the repo's GitHub Actions).
// CI sets up the workflow in the repo; its build posts back through /:id/deploy-callback.
router.put('/:id/build-source', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  const source = req.body && req.body.source;
  if (!['genofx', 'ci'].includes(source)) return res.status(400).json({ error: "source must be 'genofx' or 'ci'" });
  try {
    await db.query(`ALTER TABLE user_functions ADD COLUMN IF NOT EXISTS build_source TEXT DEFAULT 'genofx'`);
    const own = await db.query(`SELECT * FROM user_functions WHERE id::text=$1 AND user_id=$2`, [req.params.id, userId]);
    if (!own.rows[0]) return res.status(404).json({ error: 'Function not found' });
    const f = own.rows[0];
    let setup = null;
    if (source === 'ci') {
      const m = /github\.com[/:]([^/]+)\/([^/.]+?)(?:\.git)?\/?$/.exec(String(f.git_url || ''));
      if (!m) return res.status(400).json({ error: 'CI builds need a GitHub repository linked to this function.' });
      setup = await require('../services/gitBuildService').setupGithubBuild({
        userId, owner: m[1], repo: m[2], service: 'function', framework: f.runtime, slug: f.slug, name: f.name,
        buildCommand: '', outputDir: '', branch: f.branch || 'main',
      });
    }
    await db.query(`UPDATE user_functions SET build_source=$2, updated_at=NOW() WHERE id=$1`, [f.id, source]);
    res.json({ function_id: f.id, build_source: source, setup });
  } catch (e) { res.status(e.status || 500).json({ error: e.message }); }
});

router.post('/:id/build', requireAuth, buildLimit, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  try {
    const ci = await db.query(`SELECT build_source FROM user_functions WHERE id::text=$1 AND user_id=$2`, [req.params.id, userId]).catch(() => ({ rows: [] }));
    if (ci.rows[0] && ci.rows[0].build_source === 'ci') {
      return res.json({ build: { id: null, status: 'ci', message: 'This function builds in your GitHub Actions. Push to its branch (or re-run the workflow in GitHub) to deploy.' } });
    }
    const gate = await meter.checkLimit(userId, 'build_minutes', 1);
    if (!gate.allowed) return res.status(402).json({ error: 'You have used the free build minutes and have no credits. Add credits to keep building.', code: 'free_limit_no_credits' });
    const f = (await db.query(`SELECT * FROM user_functions WHERE id=$1 AND user_id=$2`, [req.params.id, userId])).rows[0];
    if (!f) return res.status(404).json({ error: 'Function not found' });
    const out = await require('../services/unifiedBuild').startFunctionBuild(userId, f);
    res.json({ build: { id: out.build.buildId, status: 'building', logs_url: `/api/build/builds/${out.build.buildId}` } });
  } catch (e) { res.status(e.status || 500).json({ error: e.message }); }
});

// ─── Invoke function ─────────────────────────────────────────────────────────
router.post('/:id/invoke', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  const { payload } = req.body;
  try {
    const func = await db.query(`SELECT * FROM user_functions WHERE id=$1 AND user_id=$2`, [req.params.id, userId]);
    if (!func.rows[0]) return res.status(404).json({ error: 'Function not found' });

    if (!(await require('../services/creditService').canInvoke(userId))) {
      return res.status(402).json({ error: 'Out of free compute and credits. Add credits to keep invoking this function.', code: 'OUT_OF_CREDITS' });
    }

    // Invoke Lambda
    const result = await lambdaDeploy.invokeFunction(req.params.id, payload || {});

    // Track invocation
    await db.query(
      `UPDATE user_functions SET invocations=invocations+1, last_invoked_at=NOW() WHERE id=$1`,
      [req.params.id]
    );

    // Log invocation
    try {
      await db.query(
        `INSERT INTO function_invocations (function_id, user_id, status, duration_ms, response_status)
         VALUES ($1, $2, $3, $4, $5)`,
        [req.params.id, userId, result.status < 400 ? 'success' : 'error', result.duration_ms, result.status]
      );
    } catch {}

    // Record + bill the invocation (free monthly compute allowance first, then from credits).
    // Free users hard-stop at \$0; the call already ran, so we only block the NEXT one.
    const bill = await require('../services/creditService').meterInvocation(userId, { memoryMb: func.rows[0].memory_mb, durationMs: result.duration_ms, responseBytes: Buffer.byteLength(JSON.stringify(result.body == null ? '' : result.body), 'utf8') });
    if (!bill.requests.ok || !bill.gbs.ok) return res.json({ success: true, result, warning: 'You are out of free compute and credits — add credits to keep invoking functions.' });
    res.json({ success: true, result });
  } catch (e) {
    sendError(res, e, 'functions');
  }
});

// ─── Invocation logs ─────────────────────────────────────────────────────────
router.get('/:id/invocations', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  const limit = Math.min(parseInt(req.query.limit) || 50, 200);
  try {
    const r = await db.query(
      `SELECT id, status, duration_ms, response_status, error, created_at
       FROM function_invocations
       WHERE function_id = $1 AND user_id = $2
       ORDER BY created_at DESC LIMIT $3`,
      [req.params.id, userId, limit]
    );
    res.json({ invocations: r.rows });
  } catch (e) {
    res.json({ invocations: [] });
  }
});

// ─── Version history ─────────────────────────────────────────────────────────
router.get('/:id/versions', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  try {
    const r = await db.query(
      `SELECT id, version_num, created_at, LENGTH(code) as code_size
       FROM function_versions WHERE function_id=$1 AND user_id=$2
       ORDER BY version_num DESC LIMIT 20`,
      [req.params.id, userId]
    );
    res.json({ versions: r.rows });
  } catch (e) {
    if (e.code === '42P01') return res.json({ versions: [] });
    res.json({ versions: [] });
  }
});

// ─── Deployments (each code version = a deploy) ──────────────────────────────
router.get('/:id/deployments', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  try {
    const own = await db.query(`SELECT status, lambda_arn, last_error, updated_at FROM user_functions WHERE id=$1 AND user_id=$2`, [req.params.id, userId]);
    if (!own.rows[0]) return res.status(404).json({ error: 'Function not found' });
    const vers = await db.query(
      `SELECT id, version_num, created_at FROM function_versions WHERE function_id=$1 AND user_id=$2 ORDER BY version_num DESC LIMIT 20`,
      [req.params.id, userId]
    ).catch(() => ({ rows: [] }));
    // Present versions as deployment history; the current row shows live status.
    const deployments = vers.rows.map((v, i) => ({
      id: v.id, version: v.version_num,
      status: i === 0 ? (own.rows[0].status === 'active' ? 'success' : own.rows[0].status) : 'success',
      error: i === 0 ? own.rows[0].last_error : null,
      created_at: v.created_at,
    }));
    if (deployments.length === 0) {
      deployments.push({ id: 'current', version: 1, status: own.rows[0].status === 'active' ? 'success' : own.rows[0].status, error: own.rows[0].last_error, created_at: own.rows[0].updated_at });
    }
    res.json({ deployments });
  } catch (e) { if (e.code === '42P01') return res.json({ deployments: [] }); res.json({ deployments: [] }); }
});

// ─── Analytics (aggregate from real invocation logs) ─────────────────────────
router.get('/:id/analytics', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  try {
    const own = await db.query(`SELECT id FROM user_functions WHERE id=$1 AND user_id=$2`, [req.params.id, userId]);
    if (!own.rows[0]) return res.status(404).json({ error: 'Function not found' });
    const totals = await db.query(
      `SELECT COUNT(*) invocations,
              COUNT(*) FILTER (WHERE status='error') errors,
              COALESCE(AVG(duration_ms),0) avg_ms,
              COALESCE(MAX(duration_ms),0) max_ms
       FROM function_invocations WHERE function_id=$1 AND user_id=$2`,
      [req.params.id, userId]
    ).catch(() => ({ rows: [{}] }));
    const series = await db.query(
      `SELECT DATE(created_at) AS d, COUNT(*) c, COUNT(*) FILTER (WHERE status='error') e
       FROM function_invocations WHERE function_id=$1 AND user_id=$2 AND created_at >= NOW() - INTERVAL '30 days'
       GROUP BY DATE(created_at) ORDER BY d`,
      [req.params.id, userId]
    ).catch(() => ({ rows: [] }));
    const t = totals.rows[0] || {};
    res.json({
      invocations: parseInt(t.invocations || 0), errors: parseInt(t.errors || 0),
      avg_ms: Math.round(parseFloat(t.avg_ms || 0)), max_ms: parseInt(t.max_ms || 0),
      series: series.rows.map(r => ({ day: r.d, count: parseInt(r.c), errors: parseInt(r.e) })),
    });
  } catch (e) { if (e.code === '42P01') return res.json({ invocations: 0, errors: 0, avg_ms: 0, series: [] }); res.json({ invocations: 0, errors: 0, avg_ms: 0, series: [] }); }
});

// ─── Environment (Functions -> Env tab) ─────────────────────────────────────
// Values are never returned. Each key says WHERE it comes from (account / project / this function) - the most
// specific scope wins at deploy. Changes are applied to the live function at once (config update, no redeploy).
router.get('/:id/env', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  try {
    const f = (await db.query(`SELECT id, env_vars FROM user_functions WHERE id::text=$1 AND user_id=$2`, [req.params.id, userId])).rows[0];
    if (!f) return res.status(404).json({ error: 'Function not found' });
    const sec = require('../services/secretsService');
    const scopes = await sec.scopesFor(userId, 'function', f.id);
    const fnTarget = `function:${f.id}`;
    const projectTargets = scopes.filter((x) => x.startsWith('project:'));
    const allTargets = ['all', ...projectTargets, fnTarget];
    const rows = await sec.listSecrets(userId, { forTargets: allTargets });
    const effective = {};
    for (const sc of allTargets) for (const r of rows.filter((x) => x.targets && x.targets.includes(sc))) effective[r.key] = { key: r.key, masked: r.masked, source: sc.split(':')[0], scope_ref: sc, updated_at: r.updated_at, overrides: effective[r.key] ? effective[r.key].source : undefined };
    let plain = {}; try { plain = typeof f.env_vars === 'string' ? JSON.parse(f.env_vars || '{}') : (f.env_vars || {}); } catch { plain = {}; }
    for (const k of Object.keys(plain)) if (!effective[k]) effective[k] = { key: k, masked: '(plain config)', source: 'config' };
    res.json({ env: Object.values(effective).sort((a, b) => a.key.localeCompare(b.key)), scopes });
  } catch (e) { sendError(res, e, 'functions'); }
});
router.put('/:id/env', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  try {
    const own = await db.query(`SELECT id FROM user_functions WHERE id::text=$1 AND user_id=$2`, [req.params.id, userId]);
    if (!own.rows[0]) return res.status(404).json({ error: 'Function not found' });
    const vars = req.body.vars && typeof req.body.vars === 'object' ? req.body.vars : { [req.body.key]: req.body.value };
    const sec = require('../services/secretsService'); const saved = [];
    for (const [k, v] of Object.entries(vars).slice(0, 50)) saved.push(await sec.setSecret(userId, { key: k, value: v, scope: `function:${own.rows[0].id}` }));
    const applied = await require('../services/envApply').applyScope(userId, `function:${own.rows[0].id}`);
    res.json({ saved: saved.map((x) => ({ key: x.key, masked: x.masked })), applied });
  } catch (e) { res.status(e.status || 500).json({ error: e.message }); }
});
router.delete('/:id/env/:key', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  try {
    const own = await db.query(`SELECT id FROM user_functions WHERE id::text=$1 AND user_id=$2`, [req.params.id, userId]);
    if (!own.rows[0]) return res.status(404).json({ error: 'Function not found' });
    const removed = await require('../services/secretsService').deleteByKey(userId, `function:${own.rows[0].id}`, req.params.key);
    const applied = await require('../services/envApply').applyScope(userId, `function:${own.rows[0].id}`);
    res.json({ removed, applied });
  } catch (e) { sendError(res, e, 'functions'); }
});

// ─── Bindings (what this function can access) ────────────────────────────────
router.get('/:id/bindings', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  try {
    const r = await db.query(`SELECT env_vars, wrangler_config FROM user_functions WHERE id=$1 AND user_id=$2`, [req.params.id, userId]);
    if (!r.rows[0]) return res.status(404).json({ error: 'Function not found' });
    // wrangler-style bindings declared for this function (D1/KV/R2/queues/services/cron), as deployed
    let wc = r.rows[0].wrangler_config;
    try { if (typeof wc === 'string') wc = JSON.parse(wc); } catch { wc = null; }
    const declared = [];
    if (wc) {
      // the stored config is the build's worker.json: its bindings sit under `bindings` (d1, kv, r2, queues, services, crons)
      if (wc.bindings && typeof wc.bindings === 'object') wc = { ...wc, d1_databases: wc.bindings.d1 || [], kv_namespaces: wc.bindings.kv || [], r2_buckets: wc.bindings.r2 || [], queues: { producers: wc.bindings.queues || [] }, services: wc.bindings.services || [], triggers: { crons: wc.bindings.crons || [] } };
      for (const d of wc.d1_databases || []) declared.push({ name: d.binding, type: 'D1 database', target: d.database_name || '', id: d.database_id || null, available: true });
      for (const k of wc.kv_namespaces || []) declared.push({ name: k.binding, type: 'KV namespace', target: k.id || '', available: true });
      let setNames = {};
      try { setNames = await require('../services/secretsService').resolveEnvForFunction(userId, req.params.id); } catch { setNames = {}; }
      for (const sc of (wc.secrets || (wc.bindings && wc.bindings.secrets) || wc.secrets_store_secrets || [])) declared.push({ name: sc.binding, type: 'Secret', target: sc.secret_name || '', available: !!(sc.secret_name && sc.secret_name in setNames) });
      for (const b of wc.r2_buckets || []) declared.push({ name: b.binding, type: 'R2 bucket', target: b.bucket || '', available: true });
      for (const p of (wc.queues && wc.queues.producers) || []) declared.push({ name: p.binding, type: 'Queue producer', target: p.queue || '', available: true });
      for (const sv of wc.services || []) declared.push({ name: sv.binding, type: 'Service', target: sv.service || '', available: true });
      for (const c of (wc.triggers && wc.triggers.crons) || []) declared.push({ name: c, type: 'Cron trigger', target: c, available: true });
    }
    // GenofX functions get a fixed binding surface (database/storage/email/functions/env)
    // exposed via the runtime SDK. Report them + any user env vars.
    let env = {};
    try { env = typeof r.rows[0].env_vars === 'string' ? JSON.parse(r.rows[0].env_vars) : (r.rows[0].env_vars || {}); } catch {}
    const bindings = [
      { name: 'database', type: 'GenofX Database', available: true },
      { name: 'storage', type: 'R2 Storage', available: true },
      { name: 'functions', type: 'Invoke other functions', available: true },
      ...Object.keys(env).map(k => ({ name: k, type: 'Env var', available: true })),
    ];
    res.json({ bindings: [...declared, ...bindings] });
  } catch (e) { res.json({ bindings: [] }); }
});

// ─── Rollback to version ─────────────────────────────────────────────────────
router.post('/:id/rollback/:versionId', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  try {
    const ver = await db.query(
      `SELECT code FROM function_versions WHERE id=$1 AND function_id=$2 AND user_id=$3`,
      [req.params.versionId, req.params.id, userId]
    );
    if (!ver.rows[0]) return res.status(404).json({ error: 'Version not found' });

    // Save current as new version before rollback
    const current = await db.query(`SELECT code FROM user_functions WHERE id=$1 AND user_id=$2`, [req.params.id, userId]);
    if (current.rows[0]) {
      await db.query(
        `INSERT INTO function_versions (function_id, user_id, code, version_num, created_at)
         VALUES ($1, $2, $3, (SELECT COALESCE(MAX(version_num),0)+1 FROM function_versions WHERE function_id=$1), NOW())`,
        [req.params.id, userId, current.rows[0].code]
      );
    }

    // Apply rollback
    await db.query(`UPDATE user_functions SET code=$2, updated_at=NOW() WHERE id=$1 AND user_id=$3`, [req.params.id, ver.rows[0].code, userId]);
    res.json({ rolled_back: true });
  } catch (e) {
    sendError(res, e, 'functions');
  }
});

// ─── Upload files (multi-file function deploy) ───────────────────────────────
router.post('/:id/upload', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  const { files } = req.body; // [{path: 'index.js', content: '...'}, {path: 'genofx.toml', content: '...'}]

  if (!files || !Array.isArray(files) || files.length === 0) {
    return res.status(400).json({ error: 'files array required: [{path, content}]' });
  }

  try {
    const func = await db.query(`SELECT * FROM user_functions WHERE id=$1 AND user_id=$2`, [req.params.id, userId]);
    if (!func.rows[0]) return res.status(404).json({ error: 'Function not found' });

    // Find main entry (index.js or main file from genofx.toml)
    let mainCode = '';
    let config = {};

    // Parse genofx.toml if present
    const tomlFile = files.find(f => f.path === 'genofx.toml');
    if (tomlFile) {
      // Simple TOML parsing (key=value lines)
      const lines = tomlFile.content.split('\n');
      let section = '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (trimmed.startsWith('[')) { section = trimmed.replace(/[\[\]]/g, ''); continue; }
        if (!trimmed || trimmed.startsWith('#')) continue;
        const [key, ...vals] = trimmed.split('=');
        const value = vals.join('=').trim().replace(/^"|"$/g, '');
        if (section) { config[section] = config[section] || {}; config[section][key.trim()] = value; }
        else { config[key.trim()] = value; }
      }
    }

    // Find main entry file
    const entryFile = files.find(f => f.path === 'index.js' || f.path === 'src/index.js' || f.path === config.main);
    if (entryFile) mainCode = entryFile.content;
    else mainCode = files[0].content; // Fallback to first file

    // Deploy with long-lived service token for bindings
    const jwt = require('jsonwebtoken');
    const jwtSecret = require('../utils/requireSecret').getAuthJwtSecret();
    const serviceToken = jwt.sign(
      { sub: userId, scope: 'function_bindings', function_id: req.params.id, type: 'service' },
      jwtSecret,
      { expiresIn: '365d' }
    );
    const deployResult = await lambdaDeploy.deployFunction({
      functionId: req.params.id,
      userId,
      code: mainCode,
      envVars: func.rows[0].env_vars ? JSON.parse(func.rows[0].env_vars) : {},
      config: { timeout: parseInt(config.timeout) || FN.timeoutSeconds(null), memory: parseInt(config.memory) || FN.memoryMb(null), bindings: config.bindings },
      userToken: serviceToken,
    });

    await db.query(
      `UPDATE user_functions SET code=$2, lambda_arn=$3, status='active', updated_at=NOW() WHERE id=$1`,
      [req.params.id, mainCode, deployResult.lambdaArn]
    );

    res.json({ deployed: true, url: fnUrl({ id: req.params.id, public_hostname: null }), files: files.length });
  } catch (e) {
    sendError(res, e, 'functions');
  }
});

// ─── Public invoke (from function.genofx.com Worker — no auth) ───────────────
router.post('/public-invoke/:id', async (req, res) => {
  const idOrHost = String(req.params.id || '').toLowerCase();
  const { method, path: reqPath, query, headers: reqHeaders, body: reqBody } = req.body;

  // Guard: id must be a UUID or a public-hostname label ({slug}-{username}).
  // A malformed id makes Postgres throw on the uuid cast (and can reset the
  // connection) — return a clean 404 instead.
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(idOrHost);
  const isHostLabel = /^[a-z0-9]([a-z0-9-]{1,61}[a-z0-9])$/.test(idOrHost);
  if (!isUuid && !isHostLabel) {
    return res.status(404).json({ error: 'Function not found' });
  }

  try {
    // Look up function (no user auth — function is public endpoint).
    // Two key types: the UUID (function.genofx.com/{id} dispatch) or the
    // public-hostname label (my-func-username.genofx.tech dispatch).
    // Workers (wrangler-style) live in user_workers but serve from the same
    // dispatch — check both tables for both key types.
    const func = await db.query(
      `SELECT * FROM user_functions WHERE ${isUuid ? 'id::text' : 'public_hostname'}=$1 AND (status='active' OR (lambda_arn IS NOT NULL AND status NOT IN ('error','deleted')))`,
      [idOrHost]);
    let fn = func.rows[0];
    let isWorker = false;
    if (!fn) {
      const w = await db.query(
        `SELECT * FROM user_workers WHERE ${isUuid ? 'id::text' : 'public_hostname'}=$1 AND status='active'`,
        [idOrHost]).catch(() => ({ rows: [] }));
      if (w.rows[0]) { fn = w.rows[0]; isWorker = true; }
    }
    if (!fn) return res.status(404).json({ error: 'Function not found' });
    if (!(await require('../services/creditService').canInvoke(fn.user_id))) {
      return res.status(402).json({ error: 'Out of free compute and credits. Add credits to keep this function running.', code: 'OUT_OF_CREDITS' });
    }
    const functionId = fn.id;
    const isWorkerRow = isWorker;

    // Build Lambda payload matching the runtime handler format
    const lambdaPayload = {
      httpMethod: method || 'GET',
      path: reqPath || '/',
      queryStringParameters: query || {},
      headers: reqHeaders || {},
      body: reqBody || null,
      isBase64Encoded: false,
    };

    // Invoke Lambda
    const result = await lambdaDeploy.invokeFunction(functionId, lambdaPayload);

    // Track invocation
    await db.query(
      isWorkerRow
        ? `UPDATE user_workers SET invocations=invocations+1 WHERE id=$1`
        : `UPDATE user_functions SET invocations=invocations+1, last_invoked_at=NOW() WHERE id=$1`,
      [functionId]
    );

    // Log invocation
    try {
      await db.query(
        `INSERT INTO function_invocations (function_id, user_id, status, duration_ms, response_status)
         VALUES ($1, $2, $3, $4, $5)`,
        [functionId, fn.user_id, result.status < 400 ? 'success' : 'error', result.duration_ms || 0, result.status || 200]
      );
    } catch {}

    // Record compute usage
    try { await require('../services/creditService').meterInvocation(fn.user_id, { memoryMb: fn.memory_mb, durationMs: result.duration_ms, responseBytes: Buffer.byteLength(JSON.stringify(result.body == null ? '' : result.body), 'utf8') }); } catch {}

    // Return structured response for Worker to serve
    res.json({
      statusCode: result.status || result.statusCode || 200,
      headers: result.headers || { 'Content-Type': 'application/json' },
      body: result.body || JSON.stringify(result.result || result),
    });
  } catch (e) {
    log('error', `[public-invoke] ${functionId}: ${e.message}`);
    res.status(500).json({ error: 'Function execution failed', detail: e.message });
  }
});

// module.exports at end of file — all routes must be defined above this line
router.post('/:id/deploy-callback', async (req, res) => {
  const functionId = req.params.id;
  const authHeader = req.headers.authorization;
  if (!authHeader) return res.status(401).json({ error: 'Missing deploy token' });

  const token = authHeader.replace('Bearer ', '');

  try {
    const localAuth = require('../services/localAuthService');
    const payload = localAuth.verifyAccessToken(token);
    const userId = payload.sub || payload.id;

    const func = await db.query(`SELECT * FROM user_functions WHERE id=$1 AND user_id=$2`, [functionId, userId]);
    if (!func.rows[0]) return res.status(404).json({ error: 'Function not found' });

    // Get zip data from request body
    const chunks = [];
    for await (const chunk of req) { chunks.push(chunk); }
    const zipBuffer = Buffer.concat(chunks);

    if (zipBuffer.length < 10) {
      return res.status(400).json({ error: 'Empty or invalid deploy package' });
    }

    // Parse genofx.toml from zip if present
    let config = { timeout: 3, memory: func.rows[0].memory_mb || 128 };
    try {
      const JSZip = require('jszip');
      const zip = await JSZip.loadAsync(zipBuffer);
      if (zip.files['genofx.toml']) {
        const tomlContent = await zip.files['genofx.toml'].async('string');
        // Simple TOML parse for key settings
        const timeoutMatch = tomlContent.match(/timeout\s*=\s*(\d+)/);
        const memoryMatch = tomlContent.match(/memory\s*=\s*(\d+)/);
        const handlerMatch = tomlContent.match(/handler\s*=\s*["']([^"']+)["']/);
        if (timeoutMatch) config.timeout = Math.min(parseInt(timeoutMatch[1]) / 1000, 10); // ms to s, max 10s
        if (memoryMatch) config.memory = Math.min(parseInt(memoryMatch[1]), 512);
        if (handlerMatch) config.handler = handlerMatch[1];
        // Parse bindings
        if (tomlContent.includes('database = true')) config.bindings = { ...config.bindings, database: true };
        if (tomlContent.includes('storage = true')) config.bindings = { ...config.bindings, storage: true };
        if (tomlContent.includes('email = true')) config.bindings = { ...config.bindings, email: true };
      }
    } catch {}

    // Deploy entire zip to Lambda (multi-file support)
    const userToken = token;
    const deployResult = await lambdaDeploy.deployFromZip({
      functionId,
      userId,
      zipBuffer,
      envVars: func.rows[0].env_vars ? (typeof func.rows[0].env_vars === 'string' ? JSON.parse(func.rows[0].env_vars) : func.rows[0].env_vars) : {},
      config,
      userToken,
    });

    // Update DB
    await db.query(
      `UPDATE user_functions SET lambda_arn=$2, status='active', last_error=NULL, updated_at=NOW() WHERE id=$1`,
      [functionId, deployResult.lambdaArn]
    );

    log.info('[Functions] Deploy callback success (zip)', { functionId, size: zipBuffer.length });
    res.json({ deployed: true, url: deployResult.url, lambdaArn: deployResult.lambdaArn });
  } catch (e) {
    log.error('[Functions] Deploy callback failed', { functionId, error: e.message });
    sendError(res, e, 'functions');
  }
});
// ─── POST /api/functions/deploy-from-github — Called by GHA inject-workflow ──
// Receives a zip of the repo from GitHub Actions and deploys to Lambda.
// Authenticated by GENOFX_DEPLOY_TOKEN (long-lived service token).
router.post('/deploy-from-github', async (req, res) => {
  const token = (req.headers.authorization || '').replace('Bearer ', '');
  if (!token) return res.status(401).json({ error: 'Missing deploy token' });

  try {
    const localAuth = require('../services/localAuthService');
    const payload = localAuth.verifyAccessToken(token);
    const userId = payload.sub || payload.id;
    const repo = req.body.repo || req.query.repo || '';

    // Find function linked to this repo
    // exact URL first (a loose LIKE lets repo="a" match the WRONG function);
    // the LIKE fallback escapes wildcards so user input can't broaden it
    const safeRepo = String(repo).replace(/[%_\\]/g, '\\$&');
    const funcR = await db.query(
      `SELECT * FROM user_functions WHERE user_id=$1 AND (git_url=$2 OR git_url LIKE $3) ORDER BY (git_url=$2) DESC, created_at DESC LIMIT 1`,
      [userId, `https://github.com/${repo}`, `%${safeRepo}%`]
    );
    if (!funcR.rows[0]) return res.status(404).json({ error: `No function linked to repo ${repo}` });
    const func = funcR.rows[0];

    // Read zip from request body (multipart: field "code")
    const multer = require('multer');
    const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 50 * 1024 * 1024 } });
    await new Promise((resolve, reject) => upload.single('code')(req, res, (err) => err ? reject(err) : resolve()));

    const zipBuffer = req.file?.buffer;
    if (!zipBuffer || zipBuffer.length < 10) return res.status(400).json({ error: 'No code archive received' });

    // Parse genofx.toml from zip if present
    let config = { timeout: 3, memory: func.memory_mb || 128 };
    let mainCode = func.code || '';
    try {
      const JSZip = require('jszip');
      const zip = await JSZip.loadAsync(zipBuffer);
      const tomlFile = zip.files['genofx.toml'];
      if (tomlFile) {
        const toml = await tomlFile.async('string');
        const tm = toml.match(/timeout\s*=\s*(\d+)/);
        const mm = toml.match(/memory\s*=\s*(\d+)/);
        if (tm) config.timeout = Math.min(parseInt(tm[1]) / 1000, 10);
        if (mm) config.memory = Math.min(parseInt(mm[1]), 512);
      }
      // Read entry file
      const entry = zip.files['index.js'] || zip.files['src/index.js'];
      if (entry) mainCode = await entry.async('string');
    } catch {}

    if (!mainCode) return res.status(400).json({ error: 'Could not find index.js in archive' });

    // Syntax check
    const syntaxErr = checkJsSyntax(mainCode);
    if (syntaxErr) return res.status(400).json({ error: `Syntax error: ${syntaxErr}` });

    // Deploy to Lambda with service token
    const jwt = require('jsonwebtoken');
    const jwtSecret = require('../utils/requireSecret').getAuthJwtSecret();
    const serviceToken = jwt.sign(
      { sub: userId, scope: 'function_bindings', function_id: func.id, type: 'service' },
      jwtSecret, { expiresIn: '365d' }
    );

    await db.query(`UPDATE user_functions SET code=$2, status='deploying', updated_at=NOW() WHERE id=$1`, [func.id, mainCode]);

    const deployResult = await lambdaDeploy.deployFunction({
      functionId: func.id, userId, code: mainCode,
      envVars: func.env_vars ? JSON.parse(func.env_vars) : {},
      config, userToken: serviceToken,
    });

    await db.query(
      `UPDATE user_functions SET lambda_arn=$2, status='active', updated_at=NOW() WHERE id=$1`,
      [func.id, deployResult.lambdaArn]
    );

    log.info('[Functions] deploy-from-github success', { functionId: func.id });
    res.json({ deployed: true, url: fnUrl(func), lambdaArn: deployResult.lambdaArn });
  } catch (e) {
    log.error('[Functions] deploy-from-github failed', { error: e.message });
    sendError(res, e, 'functions');
  }
});

module.exports = router;
