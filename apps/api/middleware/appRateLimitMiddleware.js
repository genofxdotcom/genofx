/**
 * App-level rate limiter with per-endpoint rules.
 *
 * Auth endpoints: 10 req / min (prevent brute force)
 * AI chat: 20 req / min per user (prevent token drain/abuse)
 * General API: 200 req / 15 min per IP
 */

const rateLimit = require('express-rate-limit');

// Auth endpoints (login, signup, password reset)
const authLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many auth attempts. Please try again later.' },
  skip: (req) => req.method === 'OPTIONS',
});

// AI chat endpoint (SSE stream — expensive)
const aiLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => req.user?.id || req.user?.sub || req.ip,
  message: { error: 'AI chat rate limit reached. Please wait a moment.' },
});

// General API fallback
const { ipKeyGenerator } = require('express-rate-limit');
const _grCrypto = require('crypto');
const generalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  // Signed-in dashboards fan out ~13 calls per page: each signed-in token gets its own budget.
  limit: (req) => (req.headers.authorization ? 3000 : 300),
  keyGenerator: (req) => (req.headers.authorization
    ? 'tok:' + _grCrypto.createHash('sha256').update(String(req.headers.authorization)).digest('hex').slice(0, 24)
    : 'ip:' + ipKeyGenerator(req.ip)),
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Rate limit exceeded. Please try again later.' },
});

module.exports = (req, res, next) => {
  const path = req.path || '';

  // Auth routes
  if (path.match(/\/api\/(auth|login|signup|reset|verify)/)) {
    return authLimiter(req, res, next);
  }

  // AI chat
  if (path.match(/\/api\/ai\/chat/)) {
    return aiLimiter(req, res, next);
  }

  // Everything else
  return generalLimiter(req, res, next);
};
