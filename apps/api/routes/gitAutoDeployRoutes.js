/**
 * Deploy on push. Mounted in two places (see server.js):
 *  - /api/git-deploy/hooks/:hookId  PUBLIC receiver for GitHub. Mounted before the JSON parser: the signature
 *    covers the raw body.
 *  - /api/git-deploy               authenticated management (enable, disable, status) for the dashboard.
 */
const express = require('express');
const { requireAuth } = require('../middleware/auth');
const gad = require('../services/gitAutoDeploy');

const receiver = express.Router();
receiver.post('/hooks/:hookId', express.raw({ type: '*/*', limit: '1mb' }), async (req, res) => {
  try {
    const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.from('');
    const out = await gad.receive(req.params.hookId, raw, req.headers);
    res.status(out.code).json(out.body);
  } catch (e) {
    require('../utils/logger').log.error('[gitAutoDeploy] receiver failed', { error: e.message });
    res.status(500).json({ error: 'receiver failed' });
  }
});

// The GitHub App's push webhook: one for every installed repository. Signed with GITHUB_APP_WEBHOOK_SECRET.
receiver.post('/app-webhook', express.raw({ type: '*/*', limit: '1mb' }), async (req, res) => {
  try {
    const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.from('');
    const out = await gad.receiveApp(raw, req.headers);
    res.status(out.code).json(out.body);
  } catch (e) {
    require('../utils/logger').log.error('[gitAutoDeploy] app webhook failed', { error: e.message });
    res.status(500).json({ error: 'receiver failed' });
  }
});

const router = express.Router();
const SERVICES = ['pages', 'functions', 'hosting'];
const check = (req, res) => {
  if (!SERVICES.includes(req.params.service)) { res.status(404).json({ error: 'unknown service' }); return false; }
  return true;
};
router.get('/:service/:id', requireAuth, async (req, res) => {
  if (!check(req, res)) return;
  res.json(await gad.status((req.user.sub || req.user.id), req.params.service, req.params.id));
});
router.post('/:service/:id', requireAuth, async (req, res) => {
  if (!check(req, res)) return;
  try { res.json(await gad.enable((req.user.sub || req.user.id), req.params.service, req.params.id)); }
  catch (e) { res.status(e.status || 500).json({ error: e.message }); }
});
router.delete('/:service/:id', requireAuth, async (req, res) => {
  if (!check(req, res)) return;
  try { res.json(await gad.disable((req.user.sub || req.user.id), req.params.service, req.params.id)); }
  catch (e) { res.status(e.status || 500).json({ error: e.message }); }
});

module.exports = { receiver, router };
