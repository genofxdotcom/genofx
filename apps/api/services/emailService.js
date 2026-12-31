/**
 * Email Service — GenofX Cloud OS
 *
 * Centralized email dispatch using the existing mailer.js (SES + SMTP fallback).
 * 28 email templates organized by category:
 *   Auth (6), Billing (7), Team (5), Community (5), System (5)
 *
 * Usage:
 *   const emailService = require('./emailService');
 *   await emailService.send('verification', { to, name, verifyUrl });
 */

const { sendMail } = require('./mailer');

const APP_NAME = process.env.APP_NAME || 'GenofX';
const APP_URL = process.env.APP_URL || 'https://dash.genofx.com';
const SUPPORT_EMAIL = process.env.SUPPORT_EMAIL || 'support@genofx.com';

// ============================================================================
// BASE TEMPLATE
// ============================================================================

function baseTemplate({ title, preheader, body, ctaText, ctaUrl, footerNote }) {
  const accent = '#7dd3fc';
  const bg = '#09090b';
  const card = '#141414';
  const text = '#e5e7eb';
  const muted = '#9ca3af';
  const border = '#262626';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${title}</title>
  ${preheader ? `<span style="display:none;max-height:0;overflow:hidden;">${preheader}</span>` : ''}
</head>
<body style="margin:0;padding:0;background:${bg};color:${text};font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:${bg};padding:32px 16px;">
    <tr><td align="center">
      <table width="100%" cellpadding="0" cellspacing="0" style="max-width:580px;background:${card};border:1px solid ${border};border-radius:12px;overflow:hidden;">
        <!-- Header -->
        <tr><td style="padding:24px 32px;border-bottom:1px solid ${border};text-align:center;">
          <span style="font-size:20px;font-weight:700;color:${text};letter-spacing:-0.5px;">${APP_NAME}</span>
        </td></tr>
        <!-- Body -->
        <tr><td style="padding:32px;">
          <h1 style="font-size:20px;font-weight:600;margin:0 0 16px;color:${text};">${title}</h1>
          ${body}
          ${ctaUrl && ctaText ? `
          <table cellpadding="0" cellspacing="0" style="margin:24px 0;">
            <tr><td style="background:${accent};border-radius:8px;">
              <a href="${ctaUrl}" target="_blank" rel="noopener" style="display:inline-block;padding:12px 24px;color:#09090b;text-decoration:none;font-weight:600;font-size:14px;">${ctaText}</a>
            </td></tr>
          </table>` : ''}
        </td></tr>
        <!-- Footer -->
        <tr><td style="padding:16px 32px;border-top:1px solid ${border};color:${muted};font-size:12px;">
          <p style="margin:0 0 8px;">${footerNote || `You're receiving this because you have an account on ${APP_NAME}.`}</p>
          <p style="margin:0;"><a href="${APP_URL}/settings/notifications" style="color:${accent};text-decoration:none;">Manage email preferences</a> · <a href="mailto:${SUPPORT_EMAIL}" style="color:${accent};text-decoration:none;">Contact support</a></p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

function p(text) {
  return `<p style="margin:0 0 12px;line-height:1.6;color:#d1d5db;font-size:14px;">${text}</p>`;
}

// ============================================================================
// TEMPLATE DEFINITIONS (28 total)
// ============================================================================

const TEMPLATES = {
  // ─── AUTH (6) ───────────────────────────────────────────────
  verification: ({ name, verifyUrl }) => ({
    subject: `Verify your ${APP_NAME} email`,
    html: baseTemplate({
      title: 'Verify Your Email',
      preheader: 'Complete your account setup',
      body: p(`Hi ${name || 'there'},`) + p(`Thanks for signing up. Please verify your email address to get started.`),
      ctaText: 'Verify Email',
      ctaUrl: verifyUrl,
      footerNote: 'If you didn\'t create an account, you can ignore this email.',
    }),
  }),

  'password-reset': ({ name, resetUrl }) => ({
    subject: `Reset your ${APP_NAME} password`,
    html: baseTemplate({
      title: 'Password Reset',
      preheader: 'Reset your password',
      body: p(`Hi ${name || 'there'},`) + p('We received a request to reset your password. Click below to choose a new one.') + p('This link expires in 1 hour.'),
      ctaText: 'Reset Password',
      ctaUrl: resetUrl,
      footerNote: 'If you didn\'t request this, your password is still safe. No action needed.',
    }),
  }),

  'password-changed': ({ name }) => ({
    subject: `Your ${APP_NAME} password was changed`,
    html: baseTemplate({
      title: 'Password Changed',
      body: p(`Hi ${name || 'there'},`) + p('Your password was successfully changed. If you didn\'t make this change, please reset your password immediately or contact support.'),
      ctaText: 'Go to Settings',
      ctaUrl: `${APP_URL}/settings/security`,
    }),
  }),

  'new-device': ({ name, device, location, time }) => ({
    subject: `New sign-in to your ${APP_NAME} account`,
    html: baseTemplate({
      title: 'New Device Sign-In',
      body: p(`Hi ${name || 'there'},`) + p(`We detected a new sign-in to your account:`) +
        `<table style="margin:12px 0;font-size:13px;color:#9ca3af;"><tr><td style="padding:4px 12px 4px 0;">Device:</td><td style="color:#e5e7eb;">${device || 'Unknown'}</td></tr><tr><td style="padding:4px 12px 4px 0;">Location:</td><td style="color:#e5e7eb;">${location || 'Unknown'}</td></tr><tr><td style="padding:4px 12px 4px 0;">Time:</td><td style="color:#e5e7eb;">${time || new Date().toISOString()}</td></tr></table>` +
        p('If this wasn\'t you, please secure your account immediately.'),
      ctaText: 'Review Activity',
      ctaUrl: `${APP_URL}/settings/security`,
    }),
  }),

  'account-locked': ({ name, reason }) => ({
    subject: `Your ${APP_NAME} account has been locked`,
    html: baseTemplate({
      title: 'Account Locked',
      body: p(`Hi ${name || 'there'},`) + p(`Your account has been temporarily locked due to: <strong>${reason || 'multiple failed login attempts'}</strong>.`) + p('Contact support if you need help regaining access.'),
      ctaText: 'Contact Support',
      ctaUrl: `mailto:${SUPPORT_EMAIL}`,
    }),
  }),

  'account-deleted': ({ name }) => ({
    subject: `Your ${APP_NAME} account has been deleted`,
    html: baseTemplate({
      title: 'Account Deleted',
      body: p(`Hi ${name || 'there'},`) + p('Your account and all associated data have been permanently deleted as requested.') + p('If this was a mistake, contact support within 30 days to attempt recovery.'),
      footerNote: 'This is the final email you\'ll receive from us.',
    }),
  }),

  // ─── BILLING (7) ──────────────────────────────────────────
  'subscription-started': ({ name, plan, amount }) => ({
    subject: `Welcome to ${APP_NAME} ${plan || 'Enterprise'}!`,
    html: baseTemplate({
      title: 'Subscription Started',
      body: p(`Hi ${name || 'there'},`) + p(`Your <strong>${plan || 'Enterprise'}</strong> subscription is now active${amount ? ` at $${amount}/month` : ''}.`) + p('You now have access to all premium features including ad-free experience, increased compute, and more.'),
      ctaText: 'View Your Plan',
      ctaUrl: `${APP_URL}/settings/billing`,
    }),
  }),

  'payment-success': ({ name, amount, invoiceUrl }) => ({
    subject: `Payment received — $${amount || '0'}`,
    html: baseTemplate({
      title: 'Payment Successful',
      body: p(`Hi ${name || 'there'},`) + p(`We've received your payment of <strong>$${amount || '0'}</strong>. Thank you!`),
      ctaText: invoiceUrl ? 'View Invoice' : 'View Billing',
      ctaUrl: invoiceUrl || `${APP_URL}/settings/billing`,
    }),
  }),

  'payment-failed': ({ name, amount, retryDate }) => ({
    subject: `Payment failed — action required`,
    html: baseTemplate({
      title: 'Payment Failed',
      body: p(`Hi ${name || 'there'},`) + p(`We were unable to process your payment of <strong>$${amount || '0'}</strong>.`) + p(`We'll retry ${retryDate ? `on ${retryDate}` : 'in 3 days'}. Please update your payment method to avoid service interruption.`),
      ctaText: 'Update Payment Method',
      ctaUrl: `${APP_URL}/settings/billing`,
    }),
  }),

  'subscription-cancelled': ({ name, endDate }) => ({
    subject: `Your ${APP_NAME} subscription has been cancelled`,
    html: baseTemplate({
      title: 'Subscription Cancelled',
      body: p(`Hi ${name || 'there'},`) + p(`Your subscription has been cancelled. You'll continue to have access until <strong>${endDate || 'the end of your billing period'}</strong>.`) + p('After that, your account will revert to the free plan.'),
      ctaText: 'Reactivate',
      ctaUrl: `${APP_URL}/settings/billing`,
    }),
  }),

  'subscription-renewed': ({ name, plan, amount, nextDate }) => ({
    subject: `Subscription renewed — ${plan || 'Enterprise'}`,
    html: baseTemplate({
      title: 'Subscription Renewed',
      body: p(`Hi ${name || 'there'},`) + p(`Your <strong>${plan || 'Enterprise'}</strong> subscription has been renewed${amount ? ` for $${amount}` : ''}.`) + p(`Next renewal: ${nextDate || 'next month'}.`),
      ctaText: 'View Billing',
      ctaUrl: `${APP_URL}/settings/billing`,
    }),
  }),

  'overage-warning': ({ name, resource, used, limit, percentage }) => ({
    subject: `Usage alert: ${resource || 'Resource'} at ${percentage || '80'}%`,
    html: baseTemplate({
      title: 'Usage Warning',
      body: p(`Hi ${name || 'there'},`) + p(`Your <strong>${resource || 'resource'}</strong> usage is at <strong>${percentage || '80'}%</strong> (${used || '?'} / ${limit || '?'}).`) + p('Overage charges may apply once you exceed your included allowance. Consider upgrading your plan.'),
      ctaText: 'Manage Usage',
      ctaUrl: `${APP_URL}/settings/billing`,
    }),
  }),

  'subscription-downgraded': ({ name, fromPlan, toPlan }) => ({
    subject: `Plan changed to ${toPlan || 'Free'}`,
    html: baseTemplate({
      title: 'Plan Downgraded',
      body: p(`Hi ${name || 'there'},`) + p(`Your plan has been changed from <strong>${fromPlan || 'Enterprise'}</strong> to <strong>${toPlan || 'Free'}</strong>.`) + p('Some features may no longer be available. You can upgrade again anytime.'),
      ctaText: 'View Plans',
      ctaUrl: `${APP_URL}/settings/billing`,
    }),
  }),

  // ─── TEAM (5) ─────────────────────────────────────────────
  'team-invitation': ({ name, inviterName, workspaceName, inviteUrl }) => ({
    subject: `${inviterName || 'Someone'} invited you to ${workspaceName || APP_NAME}`,
    html: baseTemplate({
      title: 'Workspace Invitation',
      body: p(`Hi ${name || 'there'},`) + p(`<strong>${inviterName || 'A team member'}</strong> invited you to join the <strong>${workspaceName || ''}</strong> workspace on ${APP_NAME}.`),
      ctaText: 'Accept Invitation',
      ctaUrl: inviteUrl || APP_URL,
    }),
  }),

  'invitation-accepted': ({ name, memberName, workspaceName }) => ({
    subject: `${memberName || 'Someone'} joined ${workspaceName || 'your workspace'}`,
    html: baseTemplate({
      title: 'Invitation Accepted',
      body: p(`Hi ${name || 'there'},`) + p(`<strong>${memberName || 'A user'}</strong> has accepted your invitation and joined <strong>${workspaceName || 'your workspace'}</strong>.`),
      ctaText: 'View Team',
      ctaUrl: `${APP_URL}/settings/team`,
    }),
  }),

  'member-removed': ({ name, workspaceName, removedBy }) => ({
    subject: `You've been removed from ${workspaceName || 'a workspace'}`,
    html: baseTemplate({
      title: 'Removed from Workspace',
      body: p(`Hi ${name || 'there'},`) + p(`You have been removed from <strong>${workspaceName || 'a workspace'}</strong>${removedBy ? ` by ${removedBy}` : ''}.`) + p('If you believe this was a mistake, contact the workspace owner.'),
    }),
  }),

  'role-changed': ({ name, workspaceName, newRole, changedBy }) => ({
    subject: `Your role in ${workspaceName || 'a workspace'} has changed`,
    html: baseTemplate({
      title: 'Role Updated',
      body: p(`Hi ${name || 'there'},`) + p(`Your role in <strong>${workspaceName || 'a workspace'}</strong> has been changed to <strong>${newRole || 'member'}</strong>${changedBy ? ` by ${changedBy}` : ''}.`),
      ctaText: 'View Workspace',
      ctaUrl: APP_URL,
    }),
  }),

  'workspace-deleted': ({ name, workspaceName, deletedBy }) => ({
    subject: `Workspace "${workspaceName || ''}" has been deleted`,
    html: baseTemplate({
      title: 'Workspace Deleted',
      body: p(`Hi ${name || 'there'},`) + p(`The workspace <strong>${workspaceName || ''}</strong> has been deleted${deletedBy ? ` by ${deletedBy}` : ''}. All data associated with this workspace has been permanently removed.`),
    }),
  }),

  // ─── COMMUNITY (5) ────────────────────────────────────────
  'new-follower': ({ name, followerName, followerHandle }) => ({
    subject: `${followerName || 'Someone'} started following you`,
    html: baseTemplate({
      title: 'New Follower',
      body: p(`Hi ${name || 'there'},`) + p(`<strong>${followerName || 'Someone'}</strong>${followerHandle ? ` (@${followerHandle})` : ''} started following you on ${APP_NAME}.`),
      ctaText: 'View Profile',
      ctaUrl: followerHandle ? `${APP_URL}/u/${followerHandle}` : APP_URL,
    }),
  }),

  'post-liked': ({ name, likerName, postPreview }) => ({
    subject: `${likerName || 'Someone'} liked your post`,
    html: baseTemplate({
      title: 'Post Liked',
      body: p(`Hi ${name || 'there'},`) + p(`<strong>${likerName || 'Someone'}</strong> liked your post${postPreview ? `: "${postPreview.substring(0, 80)}..."` : '.'}`),
      ctaText: 'View Post',
      ctaUrl: APP_URL,
    }),
  }),

  'post-replied': ({ name, replierName, postPreview, replyPreview }) => ({
    subject: `${replierName || 'Someone'} replied to your post`,
    html: baseTemplate({
      title: 'New Reply',
      body: p(`Hi ${name || 'there'},`) + p(`<strong>${replierName || 'Someone'}</strong> replied to your post${postPreview ? `: "${postPreview.substring(0, 60)}..."` : ''}.`) + (replyPreview ? `<blockquote style="margin:12px 0;padding:8px 12px;border-left:3px solid #7dd3fc;color:#9ca3af;font-size:13px;">${replyPreview.substring(0, 140)}</blockquote>` : ''),
      ctaText: 'View Reply',
      ctaUrl: APP_URL,
    }),
  }),

  'mentioned': ({ name, mentionerName, context }) => ({
    subject: `${mentionerName || 'Someone'} mentioned you`,
    html: baseTemplate({
      title: 'You Were Mentioned',
      body: p(`Hi ${name || 'there'},`) + p(`<strong>${mentionerName || 'Someone'}</strong> mentioned you in ${context || 'a post'}.`),
      ctaText: 'View',
      ctaUrl: APP_URL,
    }),
  }),

  'weekly-digest': ({ name, stats }) => ({
    subject: `Your weekly ${APP_NAME} digest`,
    html: baseTemplate({
      title: 'Weekly Digest',
      body: p(`Hi ${name || 'there'},`) + p('Here\'s what happened this week:') +
        `<table style="margin:12px 0;font-size:13px;width:100%;">
          <tr><td style="padding:6px 0;color:#9ca3af;">New followers</td><td style="text-align:right;color:#e5e7eb;font-weight:600;">${stats?.newFollowers || 0}</td></tr>
          <tr><td style="padding:6px 0;color:#9ca3af;">Post likes</td><td style="text-align:right;color:#e5e7eb;font-weight:600;">${stats?.likes || 0}</td></tr>
          <tr><td style="padding:6px 0;color:#9ca3af;">Replies</td><td style="text-align:right;color:#e5e7eb;font-weight:600;">${stats?.replies || 0}</td></tr>
          <tr><td style="padding:6px 0;color:#9ca3af;">Profile views</td><td style="text-align:right;color:#e5e7eb;font-weight:600;">${stats?.profileViews || 0}</td></tr>
        </table>`,
      ctaText: 'Open Dashboard',
      ctaUrl: APP_URL,
    }),
  }),

  // ─── SYSTEM (5) ───────────────────────────────────────────
  'compute-limit': ({ name, used, limit }) => ({
    subject: `Compute limit approaching (${used || '?'}/${limit || '?'} min)`,
    html: baseTemplate({
      title: 'Compute Limit Warning',
      body: p(`Hi ${name || 'there'},`) + p(`You've used <strong>${used || '?'}</strong> of your <strong>${limit || '?'}</strong> daily compute minutes.`) + p('Once exhausted, running sessions will be suspended until tomorrow.'),
      ctaText: 'View Usage',
      ctaUrl: `${APP_URL}/settings/billing`,
    }),
  }),

  'storage-limit': ({ name, used, limit, percentage }) => ({
    subject: `Storage at ${percentage || '80'}% capacity`,
    html: baseTemplate({
      title: 'Storage Limit Warning',
      body: p(`Hi ${name || 'there'},`) + p(`Your storage is at <strong>${percentage || '80'}%</strong> (${used || '?'} / ${limit || '?'}).`) + p('Consider removing unused files or upgrading your plan.'),
      ctaText: 'Manage Storage',
      ctaUrl: `${APP_URL}/files`,
    }),
  }),

  'compute-exhausted': ({ name }) => ({
    subject: `Daily compute limit reached`,
    html: baseTemplate({
      title: 'Compute Limit Reached',
      body: p(`Hi ${name || 'there'},`) + p('You\'ve reached your daily compute limit. All running cloud sessions have been suspended.') + p('Your limit resets at midnight UTC. Upgrade to Enterprise for more compute time.'),
      ctaText: 'Upgrade Plan',
      ctaUrl: `${APP_URL}/settings/billing`,
    }),
  }),

  'changelog': ({ title: changeTitle, version, changes }) => ({
    subject: `${APP_NAME} ${version || ''} — What's new`,
    html: baseTemplate({
      title: changeTitle || `What's New in ${APP_NAME}`,
      body: p(`We've shipped some updates:`) +
        (Array.isArray(changes) ? `<ul style="margin:12px 0;padding-left:20px;color:#d1d5db;font-size:14px;line-height:1.8;">${changes.map(c => `<li>${c}</li>`).join('')}</ul>` : p(changes || '')),
      ctaText: 'See Full Changelog',
      ctaUrl: `${APP_URL}/changelog`,
    }),
  }),

  'maintenance': ({ scheduledAt, duration, reason }) => ({
    subject: `Scheduled maintenance — ${scheduledAt || 'upcoming'}`,
    html: baseTemplate({
      title: 'Scheduled Maintenance',
      body: p('We\'re performing scheduled maintenance to improve performance and reliability.') +
        `<table style="margin:12px 0;font-size:13px;color:#9ca3af;"><tr><td style="padding:4px 12px 4px 0;">When:</td><td style="color:#e5e7eb;">${scheduledAt || 'TBD'}</td></tr><tr><td style="padding:4px 12px 4px 0;">Duration:</td><td style="color:#e5e7eb;">${duration || '~30 minutes'}</td></tr><tr><td style="padding:4px 12px 4px 0;">Impact:</td><td style="color:#e5e7eb;">${reason || 'Brief service interruption'}</td></tr></table>` +
        p('Active sessions will be saved automatically. No data will be lost.'),
      ctaText: 'Status Page',
      ctaUrl: 'https://status.genofx.com',
    }),
  }),
};

// ============================================================================
// PUBLIC API
// ============================================================================

/**
 * Send a templated email.
 * @param {string} templateName - One of the 28 template keys
 * @param {object} params - Must include `to` (recipient email) + template-specific fields
 * @returns {Promise<object|null>}
 */
async function send(templateName, params) {
  const templateFn = TEMPLATES[templateName];
  if (!templateFn) {
    console.error(`[EmailService] Unknown template: ${templateName}`);
    return null;
  }

  const { to, ...data } = params;
  if (!to) {
    console.error(`[EmailService] Missing 'to' field for template: ${templateName}`);
    return null;
  }

  try {
    const { subject, html } = templateFn(data);
    return await sendMail({ to, subject, html, text: subject });
  } catch (error) {
    console.error(`[EmailService] Failed to send ${templateName} to ${to}:`, error.message);
    return null;
  }
}

/**
 * List all available template names (for validation / CMS preview).
 */
function listTemplates() {
  return Object.keys(TEMPLATES);
}

module.exports = { send, listTemplates, TEMPLATES };
