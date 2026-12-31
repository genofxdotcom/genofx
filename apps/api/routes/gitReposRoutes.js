/**
 * GET /api/git/repos — unified, searchable, paginated repository listing for GitHub + GitLab.
 *
 *   ?provider=github|gitlab   (required)
 *   &account_id=<uuid>        (optional — defaults to the user's default connection)
 *   &q=<text>                 (optional — searched across the FULL cached index, ranked)
 *   &offset=0&limit=50        (limit 1..100)
 *   &refresh=1                (bypass the cache)
 *
 * Errors are `{ error, code }` with a status the dash will NOT mistake for a GenofX session expiry:
 * never 401 for a provider problem (useAuthFetch treats 401 as "log the user out").
 *   not_connected → 404 · reconnect_required → 424 · rate_limited → 429 (+Retry-After) · forbidden → 424 · upstream → 502
 */
const express = require('express');
const router = express.Router();
const { requireAuth } = require('../middleware/auth');
const { log } = require('../utils/logger');
const { listRepos, GitError } = require('../services/gitRepoService');

const STATUS = { not_connected: 404, reconnect_required: 424, forbidden: 424, token_invalid: 424, rate_limited: 429, bad_request: 400, upstream: 502 };

router.get('/repos', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  const provider = String(req.query.provider || '').toLowerCase();
  if (provider !== 'github' && provider !== 'gitlab') return res.status(400).json({ error: 'provider must be github or gitlab', code: 'bad_request' });

  const q = String(req.query.q || '').slice(0, 100);
  const offset = Math.max(0, parseInt(req.query.offset, 10) || 0);
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 50));
  const refresh = req.query.refresh === '1' || req.query.refresh === 'true';

  try {
    const out = await listRepos({ userId, provider, accountId: req.query.account_id, q, offset, limit, refresh });
    res.set('Cache-Control', 'private, no-store');
    res.json(out);
  } catch (e) {
    if (e instanceof GitError) {
      if (e.retryAfter) res.set('Retry-After', String(e.retryAfter));
      if (e.code === 'upstream') log.warn('[gitRepos] upstream error', { provider, userId, msg: e.message });
      return res.status(STATUS[e.code] || 502).json({ error: e.message, code: e.code, retry_after: e.retryAfter || undefined });
    }
    log.error('[gitRepos] unexpected', { provider, userId, error: e.message });
    res.status(500).json({ error: 'Could not load repositories', code: 'internal' });
  }
});

module.exports = router;
