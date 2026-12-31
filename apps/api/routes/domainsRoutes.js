const { sendError } = require('../utils/sendError');
/**
 * Custom domains — unified add/list/verify/delete for pages, functions, hosting.
 * Mounted at /api/domains. The CNAME target depends on the service:
 *   pages    → {slug}.genofx.page
 *   hosting  → {slug}.genofx.app   (or the app's assigned domain)
 *   functions→ function.genofx.com
 * Once added, the domain is auto-allowed by CORS (domainsService cache).
 */
const express = require('express');
const router = express.Router();
const { requireAuth } = require('../middleware/auth');
const db = require('../config/db');
const domains = require('../services/domainsService');

// Resolve the CNAME target the user should point their domain at.
async function cnameTargetFor(userId, service, refId) {
  try {
    if (service === 'pages') {
      const r = await db.query(`SELECT slug FROM user_sites WHERE id=$1 AND user_id=$2`, [refId, userId]);
      return r.rows[0] ? `${r.rows[0].slug}.genofx.page` : null;
    }
    if (service === 'hosting') {
      const r = await db.query(`SELECT domain FROM hosting_apps WHERE id=$1 AND user_id=$2`, [refId, userId]);
      return r.rows[0]?.domain || null;
    }
    if (service === 'functions') return 'genofx.tech (your {function}-{username} subdomain)';
  } catch {}
  return null;
}

// GET /api/domains?service=&ref_id=
router.get('/', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  const { service, ref_id } = req.query;
  if (!service || !ref_id) return res.status(400).json({ error: 'service and ref_id required' });
  try {
    const rows = await domains.listDomains(userId, service, ref_id);
    const cname_target = await cnameTargetFor(userId, service, ref_id);
    res.json({ domains: rows, cname_target });
  } catch (e) {
    if (e.code === '42P01') return res.json({ domains: [], cname_target: null });
    sendError(res, e, 'domainsRoutes');
  }
});

// POST /api/domains { service, ref_id, domain }
router.post('/', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  const { service, ref_id, domain } = req.body;
  if (!service || !ref_id || !domain) return res.status(400).json({ error: 'service, ref_id, domain required' });
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(domain)) return res.status(400).json({ error: 'Invalid domain' });
  try {
    const cname_target = await cnameTargetFor(userId, service, ref_id);
    const row = await domains.addDomain(userId, { service, ref_id, domain, cname_target });
    // Also mirror onto the service row's custom_domain column for backward compat.
    try {
      if (service === 'pages') await db.query(`UPDATE user_sites SET custom_domain=$2 WHERE id=$1 AND user_id=$3`, [ref_id, row.domain, userId]);
      if (service === 'hosting') await db.query(`UPDATE hosting_apps SET custom_domain=$2 WHERE id=$1 AND user_id=$3`, [ref_id, row.domain, userId]);
    } catch {}
    res.status(201).json({
      domain: row,
      cname_target,
      instructions: cname_target
        ? `Add a CNAME record: ${row.domain} → ${cname_target}. Then click Verify.`
        : `Point ${row.domain} at your service, then click Verify.`,
    });
  } catch (e) {
    if (e.code === '23505') return res.status(409).json({ error: 'That domain is already registered' });
    sendError(res, e, 'domainsRoutes');
  }
});

// POST /api/domains/:id/verify
router.post('/:id/verify', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  try {
    const row = await domains.verifyDomain(userId, req.params.id);
    if (!row) return res.status(404).json({ error: 'Domain not found' });
    res.json({ domain: row, verified: row.verified });
  } catch (e) { sendError(res, e, 'domainsRoutes'); }
});

// DELETE /api/domains/:id
router.delete('/:id', requireAuth, async (req, res) => {
  const userId = req.user.sub || req.user.id;
  try {
    const row = await domains.deleteDomain(userId, req.params.id);
    if (!row) return res.status(404).json({ error: 'Domain not found' });
    res.json({ deleted: true });
  } catch (e) { sendError(res, e, 'domainsRoutes'); }
});

module.exports = router;
