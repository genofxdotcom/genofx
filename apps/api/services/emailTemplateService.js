/**
 * Email Template Service — GenofX Cloud OS
 *
 * SES-backed transactional email service using HTML templates with {{variable}} placeholders.
 * All sends are wrapped in safeSend (try/catch, log error, return null on failure).
 *
 * Templates: session-limit-warning, storage-warning, enterprise-welcome,
 *            enterprise-cancellation, app-approved, app-rejected, weekly-usage-summary
 *
 * Usage:
 *   const emailTemplateService = require('./emailTemplateService');
 *   await emailTemplateService.sendSessionLimitWarning('user@example.com', { active: 1, max: 1 });
 */

const { SESClient, SendEmailCommand } = require('@aws-sdk/client-ses');
const fs = require('fs');
const path = require('path');

// ============================================================================
// CONFIGURATION
// ============================================================================

const SES_REGION = 'ap-south-1';
const FROM_ADDRESS = 'noreply@genofx.com';
const TEMPLATES_DIR = path.join(__dirname, '..', 'templates');

const sesClient = new SESClient({
  region: SES_REGION,
  ...(process.env.AWS_ACCESS_KEY_ID && process.env.AWS_SECRET_ACCESS_KEY
    ? {
        credentials: {
          accessKeyId: process.env.AWS_ACCESS_KEY_ID,
          secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
        },
      }
    : {}),
});

// ============================================================================
// TEMPLATE LOADING & RENDERING
// ============================================================================

/**
 * Load an HTML template from the templates directory.
 * @param {string} templateName - Template filename without extension
 * @returns {string} Raw HTML template content
 */
function loadTemplate(templateName) {
  const templatePath = path.join(TEMPLATES_DIR, `${templateName}.html`);
  return fs.readFileSync(templatePath, 'utf8');
}

/**
 * Replace all {{variable}} placeholders in a template with provided data.
 * @param {string} html - Raw HTML template
 * @param {object} data - Key-value pairs for replacement
 * @returns {string} Rendered HTML
 */
function renderTemplate(html, data) {
  return html.replace(/\{\{(\w+)\}\}/g, (match, key) => {
    return data[key] !== undefined ? String(data[key]) : match;
  });
}

// ============================================================================
// SAFE SEND WRAPPER
// ============================================================================

/**
 * Wrap an email send in try/catch. Logs errors, returns null on failure.
 * @param {string} toEmail - Recipient email
 * @param {string} subject - Email subject line
 * @param {string} htmlBody - Rendered HTML body
 * @param {string} templateName - For logging purposes
 * @returns {Promise<object|null>} SES response or null on failure
 */
async function safeSend(toEmail, subject, htmlBody, templateName) {
  try {
    const command = new SendEmailCommand({
      Destination: { ToAddresses: [toEmail] },
      Message: {
        Body: {
          Html: { Data: htmlBody, Charset: 'UTF-8' },
          Text: { Data: subject, Charset: 'UTF-8' },
        },
        Subject: { Data: subject, Charset: 'UTF-8' },
      },
      Source: FROM_ADDRESS,
    });

    const result = await sesClient.send(command);
    return result;
  } catch (error) {
    console.error(`[EmailTemplateService] Failed to send ${templateName} to ${toEmail}:`, error.message);
    return null;
  }
}

// ============================================================================
// EMAIL SEND FUNCTIONS
// ============================================================================

/**
 * Send session limit warning email.
 * @param {string} toEmail
 * @param {{ userName: string, activeCount: number, maxSessions: number, tier: string }} data
 * @returns {Promise<object|null>}
 */
async function sendSessionLimitWarning(toEmail, { userName, activeCount, maxSessions, tier }) {
  const html = loadTemplate('session-limit-warning');
  const rendered = renderTemplate(html, { userName, activeCount, maxSessions, tier });
  return safeSend(toEmail, 'Session Limit Reached', rendered, 'session-limit-warning');
}

/**
 * Send storage 80% warning email.
 * @param {string} toEmail
 * @param {{ userName: string, usedGB: number, totalGB: number, percentUsed: number }} data
 * @returns {Promise<object|null>}
 */
async function sendStorageWarning(toEmail, { userName, usedGB, totalGB, percentUsed }) {
  const html = loadTemplate('storage-warning');
  const rendered = renderTemplate(html, { userName, usedGB, totalGB, percentUsed });
  return safeSend(toEmail, 'Storage Almost Full', rendered, 'storage-warning');
}

/**
 * Send enterprise welcome email.
 * @param {string} toEmail
 * @param {{ userName: string, planName: string }} data
 * @returns {Promise<object|null>}
 */
async function sendEnterpriseWelcome(toEmail, { userName, planName }) {
  const html = loadTemplate('enterprise-welcome');
  const rendered = renderTemplate(html, { userName, planName });
  return safeSend(toEmail, `Welcome to GenofX ${planName}!`, rendered, 'enterprise-welcome');
}

/**
 * Send enterprise cancellation email.
 * @param {string} toEmail
 * @param {{ userName: string, endDate: string }} data
 * @returns {Promise<object|null>}
 */
async function sendEnterpriseCancellation(toEmail, { userName, endDate }) {
  const html = loadTemplate('enterprise-cancellation');
  const rendered = renderTemplate(html, { userName, endDate });
  return safeSend(toEmail, 'Your Enterprise Subscription Has Been Cancelled', rendered, 'enterprise-cancellation');
}

/**
 * Send app approval notification.
 * @param {string} toEmail
 * @param {{ userName: string, appName: string, appSlug: string }} data
 * @returns {Promise<object|null>}
 */
async function sendAppApproval(toEmail, { userName, appName, appSlug }) {
  const html = loadTemplate('app-approved');
  const rendered = renderTemplate(html, { userName, appName, appSlug });
  return safeSend(toEmail, `Your App "${appName}" Has Been Approved!`, rendered, 'app-approved');
}

/**
 * Send app rejection notification.
 * @param {string} toEmail
 * @param {{ userName: string, appName: string, reviewerNotes: string }} data
 * @returns {Promise<object|null>}
 */
async function sendAppRejection(toEmail, { userName, appName, reviewerNotes }) {
  const html = loadTemplate('app-rejected');
  const rendered = renderTemplate(html, { userName, appName, reviewerNotes });
  return safeSend(toEmail, `Update on Your App Submission "${appName}"`, rendered, 'app-rejected');
}

/**
 * Send weekly usage summary (Enterprise only).
 * @param {string} toEmail
 * @param {{ userName: string, computeHours: number, storageUsedGB: number, sessionsLaunched: number, weekStartDate: string, weekEndDate: string }} data
 * @returns {Promise<object|null>}
 */
async function sendWeeklyUsageSummary(toEmail, { userName, computeHours, storageUsedGB, sessionsLaunched, weekStartDate, weekEndDate }) {
  const html = loadTemplate('weekly-usage-summary');
  const rendered = renderTemplate(html, { userName, computeHours, storageUsedGB, sessionsLaunched, weekStartDate, weekEndDate });
  return safeSend(toEmail, 'Your Weekly Usage Summary', rendered, 'weekly-usage-summary');
}

// ============================================================================
// EXPORTS
// ============================================================================

module.exports = {
  sendSessionLimitWarning,
  sendStorageWarning,
  sendEnterpriseWelcome,
  sendEnterpriseCancellation,
  sendAppApproval,
  sendAppRejection,
  sendWeeklyUsageSummary,
  // Exposed for testing
  loadTemplate,
  renderTemplate,
  safeSend,
};
