const authBootstrapService = require('../services/authBootstrapService');

const GATE_MAX_MS = parseInt(process.env.AUTH_GATE_MAX_MS || '0', 10);

function elapsedMsSince(startedAt) {
  if (!startedAt) return 0;
  const parsed = Date.parse(startedAt);
  if (Number.isNaN(parsed)) return 0;
  return Date.now() - parsed;
}

module.exports = function authReadinessMiddleware(req, res, next) {
  if (authBootstrapService.isReady()) {
    return next();
  }

  const status = authBootstrapService.getStatus();
  const elapsedMs = elapsedMsSince(status.startedAt);
  if (elapsedMs >= GATE_MAX_MS) {
    return next();
  }

  return res.status(503).json({
    error: 'Authentication service is starting',
    code: 'AUTH_SERVICE_STARTING',
    retryAfter: 10,
    details: {
      startedAt: status.startedAt,
      completedAt: status.completedAt,
      ready: status.ready,
    },
  });
};
