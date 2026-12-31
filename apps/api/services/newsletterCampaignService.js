/**
 * Newsletter campaigns: pre-built template, audience filter, variables per person, signed open and click tracking,
 * one-click unsubscribe headers, sent through SES as raw MIME (so the headers reach the inbox).
 *
 * Sending: one message at a time, paced at ~10 per second, under the SES account rate (14/s). A campaign runs in the
 * background and records sent/failed counts. Bounces and complaints arrive from SES (services/newsletterFeedback).
 */
const crypto = require('crypto');
const nodemailer = require('nodemailer');
const { SESv2Client, SendEmailCommand } = require('@aws-sdk/client-sesv2');
const db = require('../config/db');
const { log } = require('../utils/logger');
const newsletter = require('./newsletterService');
const templates = require('./newsletterTemplates');
const tracking = require('./newsletterTracking');
const audience = require('./newsletterAudience');

const API = process.env.APP_URL_API || 'https://api.genofx.com';
const FROM_ADDRESS = process.env.NEWSLETTER_FROM || 'GenofX <hello@genofx.com>';
const REPLY_TO = process.env.NEWSLETTER_REPLY_TO || 'hello@genofx.com';
const ADDRESS = 'GenofX, Plot No. 398, 1st & 2nd Floor, Service Road East, I-9/3, Islamabad, Pakistan';
const PACE_MS = parseInt(process.env.NEWSLETTER_PACE_MS || '110', 10);
const CONFIG_SET = process.env.NEWSLETTER_CONFIG_SET || 'genofx-newsletter'; // SES config set: bounces and complaints to SNS
const DASHBOARD = process.env.APP_URL || 'https://dash.genofx.com';

const ses = new SESv2Client({
  region: 'ap-south-1',
  credentials: { accessKeyId: process.env.AWS_ACCESS_KEY_ID || process.env.SMTP_USER, secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY },
});
const mime = nodemailer.createTransport({ streamTransport: true, buffer: true, newline: 'unix' });

const tablesReady = (async () => {
  await db.query(`
    CREATE TABLE IF NOT EXISTS newsletter_campaigns (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      subject TEXT NOT NULL,
      body_html TEXT,
      template_key TEXT,
      audience JSONB NOT NULL DEFAULT '{}'::jsonb,
      status TEXT NOT NULL DEFAULT 'sending',
      total INT NOT NULL DEFAULT 0,
      sent INT NOT NULL DEFAULT 0,
      failed INT NOT NULL DEFAULT 0,
      created_by TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      finished_at TIMESTAMPTZ
    )`);
  await db.query(`ALTER TABLE newsletter_campaigns ADD COLUMN IF NOT EXISTS template_key TEXT`); // holds the layout key
  await db.query(`ALTER TABLE newsletter_campaigns ADD COLUMN IF NOT EXISTS body_blocks JSONB NOT NULL DEFAULT '[]'::jsonb`);
  await db.query(`ALTER TABLE newsletter_campaigns ADD COLUMN IF NOT EXISTS audience JSONB NOT NULL DEFAULT '{}'::jsonb`);
  await db.query(`
    CREATE TABLE IF NOT EXISTS newsletter_events (
      id BIGSERIAL PRIMARY KEY,
      campaign_id UUID,
      email TEXT NOT NULL,
      kind TEXT NOT NULL,          -- open | click | unsubscribe | bounce | complaint
      detail TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);
  await db.query(`ALTER TABLE newsletter_events ALTER COLUMN campaign_id DROP NOT NULL`);
  await db.query(`CREATE INDEX IF NOT EXISTS newsletter_events_campaign ON newsletter_events (campaign_id, kind)`);
  await db.query(`ALTER TABLE newsletter_subscribers ADD COLUMN IF NOT EXISTS bounced_at TIMESTAMPTZ`);
  await db.query(`ALTER TABLE newsletter_subscribers ADD COLUMN IF NOT EXISTS complaint_at TIMESTAMPTZ`);
})().catch((e) => log.error('[newsletter] tables not ready', { error: e.message }));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const unsubscribeUrl = (email) => `${API}/api/newsletter/unsubscribe?email=${encodeURIComponent(email)}&t=${newsletter.unsubscribeToken(email)}`;

/** Build the message for one person: layout + blocks + variables, tracking, footer, headers. */
function messageFor({ campaignId, layoutKey, blocks, subject, person }) {
  const vars = { first_name: person.first_name, full_name: person.full_name, username: person.username, email: person.email, dashboard_url: DASHBOARD };
  const unsub = unsubscribeUrl(person.email) + (campaignId ? `&c=${campaignId}` : '');
  const footer = `You get this because you asked for the GenofX newsletter. <a href="${unsub}" style="color:#3C24DB">Unsubscribe</a> at any time. Account emails (password reset, receipts) still come to you.<br>${ADDRESS}`;
  let html = templates.renderEmail({ layout: layoutKey, blocks, vars, footer });
  const text = templates.renderText(blocks, vars, `You get this because you asked for the GenofX newsletter. Unsubscribe: ${unsub}\n${ADDRESS}`);
  if (campaignId) {
    html = tracking.trackLinks(html, campaignId, person.email);
    html = html.replace('</body>', '') + `<img src="${tracking.openUrl(campaignId, person.email)}" width="1" height="1" alt="" style="display:block;border:0">`;
  }
  return {
    subject: subject || 'GenofX',
    html,
    text,
    headers: {
      'List-Unsubscribe': `<${unsub}>, <mailto:${REPLY_TO}?subject=unsubscribe>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    },
  };
}

/** Raw MIME with our headers, sent through SES. Message-ID is ours so bounces can be matched. */
async function sendRaw({ to, subject, html, text, headers, campaignId }) {
  const messageId = `<${crypto.randomUUID()}@genofx.com>`;
  const info = await mime.sendMail({
    from: FROM_ADDRESS, to, subject, html, text, replyTo: REPLY_TO, headers, messageId,
    date: new Date(),
  });
  await ses.send(new SendEmailCommand({
    FromEmailAddress: FROM_ADDRESS,
    Destination: { ToAddresses: [to] },
    Content: { Raw: { Data: info.message } },
    ...(CONFIG_SET ? { ConfigurationSetName: CONFIG_SET } : {}),
    ...(campaignId ? { EmailTags: [{ Name: 'campaign', Value: campaignId }] } : {}),
  }));
  return messageId;
}

/** Send one test copy to an address (not recorded as a campaign). Sample data fills the variables. */
async function sendTest({ layoutKey, blocks, subject, to }) {
  const v = templates.validateBlocks(blocks);
  if (!v.ok) { const e = new Error(v.error); e.code = 'invalid_message'; throw e; }
  const person = { email: to, first_name: 'Test', full_name: 'Test Person', username: 'test' };
  const m = messageFor({ campaignId: null, layoutKey, blocks, subject, person });
  await sendRaw({ to, subject: `[test] ${m.subject}`, html: m.html, text: m.text, headers: m.headers });
  return { sent: true, to };
}

async function running() {
  await tablesReady;
  const { rows } = await db.query(`SELECT id FROM newsletter_campaigns WHERE status = 'sending' AND created_at > NOW() - interval '6 hours' LIMIT 1`);
  return rows[0] || null;
}

/** Start a campaign: layout, message blocks, audience filter. Returns the row at once; sending runs in the background. */
async function startCampaign({ layoutKey, blocks, subject, filter, by }) {
  await tablesReady;
  if (!templates.LAYOUTS[layoutKey]) { const e = new Error('Unknown layout'); e.code = 'unknown_layout'; throw e; }
  const v = templates.validateBlocks(blocks);
  if (!v.ok) { const e = new Error(v.error); e.code = 'invalid_message'; throw e; }
  if (!subject || !subject.trim()) { const e = new Error('Write a subject.'); e.code = 'invalid_message'; throw e; }
  if (await running()) { const e = new Error('A campaign is already sending. Wait for it to finish.'); e.code = 'campaign_running'; throw e; }
  const people = await audience.recipients(filter);
  const subj = subject.trim().slice(0, 150);
  const { rows } = await db.query(
    `INSERT INTO newsletter_campaigns (subject, template_key, body_blocks, audience, status, total, created_by)
     VALUES ($1,$2,$3,$4,'sending',$5,$6) RETURNING *`,
    [subj, layoutKey, JSON.stringify(blocks), JSON.stringify(filter || {}), people.length, by || null]);
  const campaign = rows[0];
  (async () => {
    let sent = 0, failed = 0;
    for (const person of people) {
      try {
        const m = messageFor({ campaignId: campaign.id, layoutKey, blocks, subject: subj, person });
        await sendRaw({ to: person.email, subject: m.subject, html: m.html, text: m.text, headers: m.headers, campaignId: campaign.id });
        sent++;
      } catch (e) {
        failed++;
        log.warn('[newsletter] send failed', { campaign: campaign.id, error: String(e.message).slice(0, 200) });
      }
      if ((sent + failed) % 50 === 0) await db.query(`UPDATE newsletter_campaigns SET sent=$2, failed=$3 WHERE id=$1`, [campaign.id, sent, failed]);
      await sleep(PACE_MS);
    }
    await db.query(`UPDATE newsletter_campaigns SET status=$2, sent=$3, failed=$4, finished_at=NOW() WHERE id=$1`,
      [campaign.id, failed === people.length && people.length > 0 ? 'failed' : 'sent', sent, failed]);
    log.info('[newsletter] campaign finished', { campaign: campaign.id, sent, failed, total: people.length });
  })().catch((e) => log.error('[newsletter] campaign crashed', { campaign: campaign.id, error: e.message }));
  return campaign;
}

/** Event recording from tracking links, unsubscribes and SES feedback. */
async function record(campaignId, email, kind, detail = null) {
  await tablesReady;
  await db.query(`INSERT INTO newsletter_events (campaign_id, email, kind, detail) VALUES ($1,$2,$3,$4)`, [campaignId, email, kind, detail]);
}

async function listCampaigns() {
  await tablesReady;
  const { rows } = await db.query(`
    SELECT c.id, c.subject, c.template_key AS layout, c.audience, c.status, c.total, c.sent, c.failed, c.created_by, c.created_at, c.finished_at,
      (SELECT COUNT(DISTINCT email) FROM newsletter_events e WHERE e.campaign_id = c.id AND e.kind = 'open')::int AS opens,
      (SELECT COUNT(DISTINCT email) FROM newsletter_events e WHERE e.campaign_id = c.id AND e.kind = 'click')::int AS clicks,
      (SELECT COUNT(*) FROM newsletter_events e WHERE e.campaign_id = c.id AND e.kind = 'unsubscribe')::int AS unsubscribes,
      (SELECT COUNT(*) FROM newsletter_events e WHERE e.campaign_id = c.id AND e.kind = 'bounce')::int AS bounces,
      (SELECT COUNT(*) FROM newsletter_events e WHERE e.campaign_id = c.id AND e.kind = 'complaint')::int AS complaints
    FROM newsletter_campaigns c ORDER BY c.created_at DESC LIMIT 50`);
  return rows;
}

async function summary() {
  await tablesReady;
  const { rows } = await db.query(`SELECT COUNT(*) FILTER (WHERE unsubscribed_at IS NULL AND bounced_at IS NULL AND complaint_at IS NULL)::int AS active,
    COUNT(*) FILTER (WHERE unsubscribed_at IS NOT NULL)::int AS unsubscribed,
    COUNT(*) FILTER (WHERE bounced_at IS NOT NULL)::int AS bounced,
    COUNT(*) FILTER (WHERE complaint_at IS NOT NULL)::int AS complained FROM newsletter_subscribers`);
  return { ...rows[0], audiences: await audience.counts(null), layouts: templates.listLayouts(), variables: templates.VARIABLES, block_types: templates.BLOCK_TYPES, audience_options: audience.AUDIENCES };
}

/** Results for the last N days, all campaigns together (dashboard header). */
async function overview(days = 30) {
  await tablesReady;
  const { rows } = await db.query(`
    SELECT
      (SELECT COUNT(*) FROM newsletter_campaigns WHERE created_at > NOW() - ($1 || ' days')::interval)::int AS campaigns,
      (SELECT COALESCE(SUM(sent),0) FROM newsletter_campaigns WHERE created_at > NOW() - ($1 || ' days')::interval)::int AS sent,
      (SELECT COUNT(DISTINCT email) FROM newsletter_events WHERE kind='open' AND created_at > NOW() - ($1 || ' days')::interval)::int AS unique_opens,
      (SELECT COUNT(DISTINCT email) FROM newsletter_events WHERE kind='click' AND created_at > NOW() - ($1 || ' days')::interval)::int AS unique_clicks,
      (SELECT COUNT(*) FROM newsletter_events WHERE kind='unsubscribe' AND created_at > NOW() - ($1 || ' days')::interval)::int AS unsubscribes,
      (SELECT COUNT(*) FROM newsletter_events WHERE kind='bounce' AND created_at > NOW() - ($1 || ' days')::interval)::int AS bounces,
      (SELECT COUNT(*) FROM newsletter_events WHERE kind='complaint' AND created_at > NOW() - ($1 || ' days')::interval)::int AS complaints`, [String(days)]);
  return { days, ...rows[0] };
}

module.exports = { sendTest, startCampaign, listCampaigns, summary, overview, record, messageFor, sendRaw, tablesReady };
