/**
 * Alert Routes — Receives webhooks from monitoring services (Pingflare, etc.)
 * Sends email notifications via SES when services go down/recover.
 *
 * POST /api/alerts/pingflare — Pingflare webhook (status change)
 */
const express = require('express');
const router = express.Router();
const { log } = require('../utils/logger');

const ALERT_SECRET = process.env.ALERT_SECRET || 'genofx-pingflare-2026';
const ALERT_EMAIL = process.env.ALERT_EMAIL || 'genofxdotcom@gmail.com';
const SENDER_EMAIL = process.env.SES_SENDER || 'noreply@genofx.com';

// ─── Pingflare Webhook ───────────────────────────────────────────────────────
router.post('/pingflare', async (req, res) => {
  // Verify secret
  const secret = req.headers['x-alert-secret'] || req.body.secret;
  if (secret !== ALERT_SECRET) {
    return res.status(403).json({ error: 'Invalid secret' });
  }

  const { monitor, status, previousStatus, statusCode, responseTime, timestamp, error } = req.body;

  if (!monitor || !status) {
    return res.json({ ignored: true, reason: 'missing fields' });
  }

  // Only alert on state changes (down/degraded) or recovery
  const isDown = status === 'down' || status === 'degraded';
  const isRecovery = previousStatus === 'down' && status === 'healthy';

  if (!isDown && !isRecovery) {
    return res.json({ received: true, action: 'none' });
  }

  // Build email
  const severity = status === 'down' ? 'CRITICAL' : status === 'degraded' ? 'WARNING' : 'RECOVERED';
  const color = status === 'down' ? '#dc2626' : status === 'degraded' ? '#f59e0b' : '#10b981';
  const subject = `[${severity}] ${monitor} — ${status === 'healthy' ? 'Recovered' : status}`;

  const html = `
<div style="font-family:sans-serif;max-width:600px;margin:0 auto">
  <div style="background:${color};color:white;padding:16px 24px;border-radius:8px 8px 0 0">
    <h2 style="margin:0;font-size:18px">${severity}: ${monitor}</h2>
  </div>
  <div style="padding:24px;background:#1a1a2e;color:#e0e0e0;border-radius:0 0 8px 8px">
    <table style="width:100%;font-size:14px;border-collapse:collapse">
      <tr><td style="padding:8px 0;color:#999">Status</td><td style="padding:8px 0;font-weight:bold">${status}</td></tr>
      <tr><td style="padding:8px 0;color:#999">Previous</td><td style="padding:8px 0">${previousStatus || '—'}</td></tr>
      ${statusCode ? `<tr><td style="padding:8px 0;color:#999">HTTP Code</td><td style="padding:8px 0">${statusCode}</td></tr>` : ''}
      ${responseTime ? `<tr><td style="padding:8px 0;color:#999">Response Time</td><td style="padding:8px 0">${responseTime}ms</td></tr>` : ''}
      ${error ? `<tr><td style="padding:8px 0;color:#999">Error</td><td style="padding:8px 0;color:#ef4444">${error}</td></tr>` : ''}
      <tr><td style="padding:8px 0;color:#999">Time</td><td style="padding:8px 0">${timestamp || new Date().toISOString()}</td></tr>
    </table>
  </div>
  <p style="font-size:10px;color:#666;margin-top:12px">GenofX Alert System • Pingflare</p>
</div>`;

  // Send via SES (reuse existing email infrastructure)
  try {
    const { SESClient, SendEmailCommand } = require('@aws-sdk/client-ses');
    const ses = new SESClient({
      region: 'ap-south-1',
      credentials: {
        accessKeyId: process.env.AWS_ACCESS_KEY_ID || '',
        secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY || '',
      },
    });

    await ses.send(new SendEmailCommand({
      Source: SENDER_EMAIL,
      Destination: { ToAddresses: [ALERT_EMAIL] },
      Message: {
        Subject: { Data: subject },
        Body: { Html: { Data: html } },
      },
    }));

    log.info(`[Alert] Sent: ${subject}`);
  } catch (e) {
    log.error('[Alert] Email send failed:', e.message);
  }

  // Also log to Analytics Engine
  try {
    const ae = require('../services/analyticsEngine');
    ae.logError('infra', `${monitor}: ${status}${error ? ` - ${error}` : ''}`, 'system', monitor);
  } catch {}

  res.json({ received: true, action: 'email_sent', subject });
});

module.exports = router;
