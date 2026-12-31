/**
 * Email Notification Service — Conditional transactional emails
 *
 * Sends from: noreply@genofx.com via AWS SES (ap-south-1)
 * 
 * Triggers:
 *   - Job failure: when a job fails after max retries
 *   - Usage alert: when user hits 80% of a meter limit
 *   - Welcome: on first login (deferred — checked via flag)
 *   - Deploy success: when a Pages site goes live
 *   - Build failure: when a build fails
 */

const { SESv2Client, SendEmailCommand } = require('@aws-sdk/client-sesv2');
const db = require('../config/db');
const { log } = require('../utils/logger');

const ses = new SESv2Client({ region: 'ap-south-1' });
const FROM_EMAIL = 'noreply@genofx.com';

/**
 * Send a transactional email.
 */
async function send({ to, subject, html, text }) {
  if (!to || !subject) return;
  try {
    await ses.send(new SendEmailCommand({
      FromEmailAddress: FROM_EMAIL,
      Destination: { ToAddresses: [to] },
      Content: {
        Simple: {
          Subject: { Data: subject },
          Body: {
            Html: html ? { Data: html } : undefined,
            Text: text ? { Data: text } : undefined,
          },
        },
      },
    }));
    log.info('[Email] Sent', { to, subject });
  } catch (e) {
    log.warn('[Email] Send failed', { to, subject, error: e.message });
  }
}

/**
 * Notify user when a Job fails after max retries.
 */
async function notifyJobFailure(userId, jobName, error) {
  const user = await getUserEmail(userId);
  if (!user) return;

  await send({
    to: user.email,
    subject: `Job "${jobName}" failed — GenofX`,
    html: `
      <div style="font-family:system-ui;max-width:500px;margin:0 auto;padding:20px">
        <h2 style="font-size:18px;margin-bottom:8px">Job Failed</h2>
        <p style="color:#666;font-size:14px">Your job <strong>${jobName}</strong> has failed after maximum retries.</p>
        <div style="background:#f5f5f5;border-radius:8px;padding:12px;margin:16px 0;font-family:monospace;font-size:12px;color:#d32f2f">
          ${error || 'Unknown error'}
        </div>
        <a href="https://dash.genofx.com/jobs" style="display:inline-block;background:#3b82f6;color:white;padding:8px 16px;border-radius:6px;text-decoration:none;font-size:13px">View Jobs</a>
        <p style="color:#999;font-size:11px;margin-top:20px">You received this because a job you created failed. Manage notifications in Settings.</p>
      </div>
    `,
  });
}

/**
 * Notify user when they hit 80% of a meter limit.
 */
async function notifyUsageAlert(userId, meter, used, limit) {
  const user = await getUserEmail(userId);
  if (!user) return;

  const percent = Math.round((used / limit) * 100);
  const meterLabel = { compute: 'Compute Requests', build_minutes: 'Build Minutes', storage: 'Storage' }[meter] || meter;

  await send({
    to: user.email,
    subject: `${percent}% of ${meterLabel} used — GenofX`,
    html: `
      <div style="font-family:system-ui;max-width:500px;margin:0 auto;padding:20px">
        <h2 style="font-size:18px;margin-bottom:8px">Usage Alert</h2>
        <p style="color:#666;font-size:14px">You've used <strong>${percent}%</strong> of your monthly ${meterLabel} quota.</p>
        <div style="background:#f5f5f5;border-radius:8px;padding:12px;margin:16px 0">
          <div style="display:flex;justify-content:space-between;font-size:13px">
            <span>${meterLabel}</span>
            <span>${used} / ${limit}</span>
          </div>
          <div style="background:#e0e0e0;border-radius:4px;height:8px;margin-top:8px;overflow:hidden">
            <div style="background:${percent >= 90 ? '#d32f2f' : '#f59e0b'};height:100%;width:${percent}%"></div>
          </div>
        </div>
        <a href="https://dash.genofx.com/settings?tab=billing" style="display:inline-block;background:#3b82f6;color:white;padding:8px 16px;border-radius:6px;text-decoration:none;font-size:13px">View Usage</a>
      </div>
    `,
  });
}

/**
 * Notify user when their Pages site deploys successfully.
 */
async function notifyDeploySuccess(userId, siteName, url) {
  const user = await getUserEmail(userId);
  if (!user) return;

  await send({
    to: user.email,
    subject: `${siteName} deployed — GenofX Pages`,
    html: `
      <div style="font-family:system-ui;max-width:500px;margin:0 auto;padding:20px">
        <h2 style="font-size:18px;margin-bottom:8px">Deploy Successful</h2>
        <p style="color:#666;font-size:14px">Your site <strong>${siteName}</strong> is now live.</p>
        <a href="${url}" style="display:inline-block;background:#10b981;color:white;padding:8px 16px;border-radius:6px;text-decoration:none;font-size:13px;margin-top:12px">Visit Site →</a>
      </div>
    `,
  });
}

/**
 * Welcome email — sent on first sign-in.
 */
async function sendWelcome(email, name) {
  await send({
    to: email,
    subject: `Welcome to GenofX`,
    html: `
      <div style="font-family:system-ui;max-width:500px;margin:0 auto;padding:20px">
        <h2 style="font-size:20px;margin-bottom:8px">Welcome, ${name || 'there'}!</h2>
        <p style="color:#666;font-size:14px">GenofX builds and deploys what you describe, from one conversation:</p>
        <ul style="color:#444;font-size:13px;line-height:2">
          <li><strong>Functions</strong> — Serverless code from your Git repository</li>
          <li><strong>Pages</strong> — Static sites, live in seconds</li>
          <li><strong>Hosting</strong> — Apps and containers from any repository</li>
          <li><strong>Database</strong> — JSON documents for your apps</li>
          <li><strong>Storage</strong> — Object storage for assets and backups</li>
        </ul>
        <a href="https://dash.genofx.com" style="display:inline-block;background:#3b82f6;color:white;padding:10px 20px;border-radius:6px;text-decoration:none;font-size:14px;margin-top:12px">Open Dashboard</a>
        <p style="color:#999;font-size:11px;margin-top:20px">Free to start: 100 functions, 10 pages sites, 1 GB storage, 1 free hosted app. No subscription, pay with credits only.</p>
      </div>
    `,
  });
}

async function getUserEmail(userId) {
  try {
    const r = await db.query(`SELECT email, username FROM users WHERE id::text=$1 OR cognito_username=$1`, [userId]);
    return r.rows[0] || null;
  } catch { return null; }
}

module.exports = { send, notifyJobFailure, notifyUsageAlert, notifyDeploySuccess, sendWelcome };
