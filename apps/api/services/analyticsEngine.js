/**
 * Analytics Engine Writer — Fire-and-forget event logging to Cloudflare Analytics Engine
 *
 * Writes structured events via CF API. Events are queryable with SQL for 90 days.
 * No table creation needed — datasets auto-create on first write.
 *
 * Datasets:
 *   genofx_requests      — API request metrics
 *   genofx_invocations   — function invocation logs
 *   genofx_errors        — error tracking
 *   genofx_ai            — AI builder usage
 *   genofx_billing       — credit events
 *   genofx_deploys       — deploy events
 */

const CF_ACCOUNT_ID = '5b49642f856e69ac463af10e6da43323';
// Events are sent to our CF Worker which has the Analytics Engine binding
const AE_WORKER_URL = process.env.AE_WORKER_URL || 'https://genofx-healthcheck.genofx.workers.dev/analytics';
const AE_SECRET = process.env.AE_SECRET || 'genofx-ae-internal-2026';

const QUEUE = [];
let flushTimer = null;
const FLUSH_INTERVAL = 5000; // 5s batch
const MAX_BATCH = 25;

/**
 * Write a single event to Analytics Engine.
 * Events are batched and flushed every 5s or when batch hits 25.
 *
 * Schema per event:
 *   blob1-blob20: string fields (indexed, queryable)
 *   double1-double20: numeric fields
 *
 * @param {string} dataset - Dataset name (e.g. 'genofx_requests')
 * @param {object} data - { blob1, blob2, ..., double1, double2, ... }
 */
function write(dataset, data) {
  // Events go to the AE worker (which holds the Analytics Engine binding) using
  // AE_SECRET — no CF token needed here. Skip only if the worker URL is unset.
  if (!AE_WORKER_URL) return;

  QUEUE.push({ dataset, ...data, _ts: Date.now() });

  if (QUEUE.length >= MAX_BATCH) {
    flush();
  } else if (!flushTimer) {
    flushTimer = setTimeout(flush, FLUSH_INTERVAL);
  }
}

async function flush() {
  if (flushTimer) { clearTimeout(flushTimer); flushTimer = null; }
  if (QUEUE.length === 0) return;

  const batch = QUEUE.splice(0, MAX_BATCH);

  try {
    await fetch(AE_WORKER_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-AE-Secret': AE_SECRET,
      },
      body: JSON.stringify({ events: batch }),
    });
  } catch (e) {
    // Fire and forget — don't crash app for analytics failures
  }
}

// ─── Convenience helpers ─────────────────────────────────────────────────────

/** Log an API request */
function logRequest(req, res, durationMs) {
  write('genofx_requests', {
    blob1: req.method,
    blob2: req.path,
    blob3: req.user?.sub || req.user?.id || 'anonymous',
    blob4: String(res.statusCode),
    double1: res.statusCode,
    double2: durationMs,
  });
}

/** Log a function invocation */
function logInvocation(functionId, userId, status, durationMs, error) {
  write('genofx_invocations', {
    blob1: functionId,
    blob2: userId,
    blob3: status, // 'success' | 'error'
    blob4: error || '',
    double1: durationMs,
    double2: status === 'error' ? 1 : 0,
  });
}

/** Log an error */
function logError(service, message, userId, path, stack) {
  write('genofx_errors', {
    blob1: service, // 'api' | 'worker' | 'function' | 'pages'
    blob2: (message || '').slice(0, 256),
    blob3: userId || 'system',
    blob4: path || '',
    blob5: (stack || '').slice(0, 500),
    double1: 1,
  });
}

/** Log an AI request */
function logAI(userId, projectId, model, inputTokens, outputTokens) {
  write('genofx_ai', {
    blob1: userId,
    blob2: projectId,
    blob3: model,
    double1: inputTokens,
    double2: outputTokens,
    double3: inputTokens + outputTokens,
  });
}

/** Log a billing event */
function logBilling(userId, type, amountCents, balanceAfter) {
  write('genofx_billing', {
    blob1: userId,
    blob2: type, // 'topup' | 'usage' | 'bonus' | 'coupon'
    double1: amountCents,
    double2: balanceAfter,
  });
}

/** Log a deploy event */
function logDeploy(siteId, userId, source, status) {
  write('genofx_deploys', {
    blob1: siteId,
    blob2: userId,
    blob3: source, // 'github' | 'upload' | 'ai-builder'
    blob4: status, // 'success' | 'failure' | 'in_progress'
    double1: status === 'success' ? 1 : 0,
  });
}

// ─── Express Middleware ──────────────────────────────────────────────────────

/** Request logging middleware — add AFTER auth middleware */
function requestLogger() {
  return (req, res, next) => {
    const start = Date.now();
    res.on('finish', () => {
      // Analytics must NEVER crash the request/response — swallow everything.
      try {
        const duration = Date.now() - start;
        if (req.path === '/api/health' || req.path === '/api/health/ready') return;
        logRequest(req, res, duration);
      } catch { /* fire-and-forget */ }
    });
    next();
  };
}

/** Error tracking middleware — add as last error handler */
function errorTracker() {
  return (err, req, res, next) => {
    logError('api', err.message, req.user?.sub || req.user?.id, req.path, err.stack);
    next(err);
  };
}

/** Log an email event (sent | received) */
function logEmail(userId, inboxId, direction) {
  write('genofx_email', {
    blob1: inboxId || '',
    blob2: userId || '',
    blob3: direction, // 'sent' | 'received'
    double1: 1,
  });
}

/** Log a build event (Fargate Spot runner) */
function logBuild(userId, buildId, status, durationSeconds, capacityType, provider) {
  write('genofx_builds', {
    blob1: userId || '',
    blob2: buildId || '',
    blob3: status,          // 'success' | 'failed' | 'interrupted'
    blob4: capacityType || 'spot', // 'spot' | 'on-demand'
    blob5: provider || 'github',   // 'github' | 'gitlab'
    double1: durationSeconds || 0,
    double2: status === 'success' ? 1 : 0,
    double3: status === 'failed' ? 1 : 0,
    double4: capacityType === 'spot' ? 1 : 0,
    double5: status === 'interrupted' ? 1 : 0,
  });
}

module.exports = {
  write,
  flush,
  logRequest,
  logInvocation,
  logError,
  logAI,
  logBilling,
  logDeploy,
  logEmail,
  logBuild,
  requestLogger,
  errorTracker,
};
