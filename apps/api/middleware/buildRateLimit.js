/**
 * Starting a build costs real capacity (a build machine, minutes). Each account may start 30 builds in 10 minutes.
 * Use after requireAuth: the budget is per account, not per address.
 */
const rateLimit = require('express-rate-limit');

module.exports = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => 'build:' + String((req.user && (req.user.sub || req.user.id)) || 'anon'),
  handler: (req, res) => res.status(429).json({ error: 'Too many builds started in a few minutes. Wait a few minutes, then try again.' }),
});
