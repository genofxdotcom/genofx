/**
 * Shadow-Write Middleware
 *
 * Intercepts mutating requests (POST / PUT / PATCH / DELETE) on
 * configured route prefixes and feeds slim snapshots to the
 * ShadowWriteService.  Runs asynchronously AFTER the response
 * has been sent, so it adds zero latency to the primary flow.
 *
 * Usage in server.js:
 *   const shadowWrite = require('./middleware/shadowWriteMiddleware');
 *   app.use(shadowWrite());       // intercepts all mutating requests
 *   // or scope it:
 *   app.use('/api/workspaces', shadowWrite({ prefix: '/api/workspaces' }));
 */

const shadowWriteService = require('../services/shadowWriteService');

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * Returns Express middleware that shadow-captures mutating requests.
 *
 * @param {Object} [opts]
 * @param {string[]} [opts.includePrefixes] - Only intercept paths starting with one of these.
 *                                            Defaults to all /api/ paths.
 * @param {string[]} [opts.excludePrefixes] - Skip these prefixes (auth, health, etc.)
 * @param {number}   [opts.maxBodySize]     - Max request body bytes to snapshot (default 2048)
 */
function shadowWriteMiddleware(opts = {}) {
  const {
    includePrefixes = ['/api/'],
    excludePrefixes = [
      '/api/auth',
      '/api/health',
      '/api/analytics',      // avoid recursive shadow-writes
      '/api/app-analytics',
    ],
    maxBodySize = 2048,
  } = opts;

  return function _shadowWrite(req, res, next) {
    // Fast-exit for non-mutating or non-applicable requests
    if (!MUTATING_METHODS.has(req.method)) return next();

    const path = req.originalUrl || req.url;
    const matched = includePrefixes.some((p) => path.startsWith(p));
    const excluded = excludePrefixes.some((p) => path.startsWith(p));
    if (!matched || excluded) return next();

    // Capture a slim snapshot of the request body (before response)
    let bodySnapshot = null;
    if (req.body && typeof req.body === 'object') {
      try {
        const raw = JSON.stringify(req.body);
        bodySnapshot = raw.length > maxBodySize
          ? JSON.parse(raw.slice(0, maxBodySize) + '"}') // crude truncation
          : req.body;
      } catch {
        bodySnapshot = null;
      }
    }

    // Hook into the response finish event to capture status code
    const originalEnd = res.end;
    res.end = function (...args) {
      // Restore original to avoid double-hook
      res.end = originalEnd;
      res.end(...args);

      // Fire-and-forget shadow capture
      try {
        const user = req.user || {};
        shadowWriteService.capture({
          workspace_id: user.workspaceId || req.headers['x-workspace-id'] || null,
          user_id: user.userId || user.id || null,
          app_id: req.headers['x-app-id'] || null,
          method: req.method,
          path,
          resource_type: null, // let service infer from path
          resource_id: req.params?.id || req.params?.appId || null,
          payload_snapshot: bodySnapshot,
          response_status: res.statusCode,
        });
      } catch (err) {
        // Never let shadow-write errors propagate
        console.error('[ShadowWrite] middleware capture error (swallowed):', err.message);
      }
    };

    next();
  };
}

module.exports = shadowWriteMiddleware;
