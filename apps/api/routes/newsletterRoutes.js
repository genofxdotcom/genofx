const express = require('express');
const router = express.Router();
const newsletter = require('../services/newsletterService');
const campaigns = require('../services/newsletterCampaignService');
const tracking = require('../services/newsletterTracking');
const feedback = require('../services/newsletterFeedback');
const { log } = require('../utils/logger');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');

const page = (title, body) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<body style="font-family:system-ui,sans-serif;background:#08090B;color:#F4F4F5;display:flex;min-height:100vh;align-items:center;justify-content:center;margin:0">
<main style="max-width:420px;padding:32px"><h1 style="font-size:20px;margin:0 0 12px">${title}</h1><p style="color:#A1A1AA;line-height:1.5">${body}</p>
<p style="margin-top:24px"><a href="https://genofx.com" style="color:#A497F7">genofx.com</a></p></main></body>`;

// GET /api/newsletter/unsubscribe?email=...&t=...&c=<campaign> (the footer link; one-click POST below)
router.get('/unsubscribe', async (req, res) => {
  try {
    const r = await newsletter.unsubscribe(req.query.email, String(req.query.t || ''));
    if (!r.ok) return res.status(400).send(page('Link not valid', 'This unsubscribe link is not valid. Use the link from the newsletter, or write to support.'));
    if (UUID.test(String(req.query.c || ''))) await campaigns.record(req.query.c, String(req.query.email).toLowerCase(), 'unsubscribe').catch(() => {});
    res.send(page('You are unsubscribed', 'You will not receive the GenofX newsletter any more. Account emails (password reset, receipts) still come to you.'));
  } catch (e) {
    log.error('[newsletter] unsubscribe failed', { error: e.message });
    res.status(500).send(page('Something went wrong', 'Please try again, or write to support.'));
  }
});

// POST for one-click mail clients (RFC 8058: List-Unsubscribe-Post)
router.post('/unsubscribe', async (req, res) => {
  try {
    const r = await newsletter.unsubscribe(req.query.email, String(req.query.t || ''));
    if (r.ok && UUID.test(String(req.query.c || ''))) await campaigns.record(req.query.c, String(req.query.email).toLowerCase(), 'unsubscribe').catch(() => {});
    res.status(r.ok ? 200 : 400).json({ ok: r.ok });
  } catch (e) { res.status(500).json({ ok: false }); }
});

// GET /api/newsletter/o/:campaign/:email/:token  -> 1x1 pixel, records an open
router.get('/o/:cid/:email/:token', async (req, res) => {
  res.set({ 'Content-Type': 'image/gif', 'Cache-Control': 'no-store' });
  res.end(GIF);
  try {
    const { cid, email, token } = req.params;
    if (UUID.test(cid) && tracking.verifyOpen(cid, email, token)) await campaigns.record(cid, email.toLowerCase(), 'open');
  } catch (e) { log.warn('[newsletter] open not recorded', { error: e.message }); }
});

// GET /api/newsletter/c/:campaign/:email/:token?u=<https url> -> records a click, then redirects
router.get('/c/:cid/:email/:token', async (req, res) => {
  const url = String(req.query.u || '');
  if (!/^https:\/\//.test(url) || !UUID.test(req.params.cid) || !tracking.verifyClick(req.params.cid, req.params.email, url, req.params.token)) {
    return res.status(400).send(page('Link not valid', 'This link is not valid.'));
  }
  await campaigns.record(req.params.cid, req.params.email.toLowerCase(), 'click', url.slice(0, 300)).catch(() => {});
  res.redirect(302, url);
});

// POST /api/newsletter/ses-events: SNS notifications for bounces and complaints (verified before use)
router.post('/ses-events', express.text({ type: '*/*', limit: '256kb' }), async (req, res) => {
  try {
    const r = await feedback.handle(req.body || '');
    if (!r.ok) log.warn('[newsletter] SES notification refused', { reason: r.reason });
    res.status(r.ok ? 200 : 403).json({ ok: r.ok });
  } catch (e) {
    log.error('[newsletter] SES notification failed', { error: e.message });
    res.status(500).json({ ok: false });
  }
});

module.exports = router;
