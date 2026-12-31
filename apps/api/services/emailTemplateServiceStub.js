/**
 * Email Template Service — STUB (Local Development)
 *
 * When AWS credentials are unavailable, this stub logs email content to console
 * and returns mock messageIds. Exports the same function signatures as the real
 * emailTemplateService.js so consumers don't need to know which is in use.
 *
 * Usage: Typically accessed via emailServiceFactory.js rather than directly.
 */

// ============================================================================
// STUB SEND FUNCTIONS
// ============================================================================

/**
 * Send session limit warning email (stub).
 * @param {string} toEmail
 * @param {{ userName: string, activeCount: number, maxSessions: number, tier: string }} data
 * @returns {Promise<{ messageId: string }>}
 */
async function sendSessionLimitWarning(toEmail, data) {
  console.log(`[STUB] sendSessionLimitWarning → to: ${toEmail}, subject: "Session Limit Reached", template: session-limit-warning`, data);
  return { MessageId: `stub-${Date.now()}` };
}

/**
 * Send storage 80% warning email (stub).
 * @param {string} toEmail
 * @param {{ userName: string, usedGB: number, totalGB: number, percentUsed: number }} data
 * @returns {Promise<{ messageId: string }>}
 */
async function sendStorageWarning(toEmail, data) {
  console.log(`[STUB] sendStorageWarning → to: ${toEmail}, subject: "Storage Almost Full", template: storage-warning`, data);
  return { MessageId: `stub-${Date.now()}` };
}

/**
 * Send enterprise welcome email (stub).
 * @param {string} toEmail
 * @param {{ userName: string, planName: string }} data
 * @returns {Promise<{ messageId: string }>}
 */
async function sendEnterpriseWelcome(toEmail, data) {
  console.log(`[STUB] sendEnterpriseWelcome → to: ${toEmail}, subject: "Welcome to GenofX Enterprise!", template: enterprise-welcome`, data);
  return { MessageId: `stub-${Date.now()}` };
}

/**
 * Send enterprise cancellation email (stub).
 * @param {string} toEmail
 * @param {{ userName: string, endDate: string }} data
 * @returns {Promise<{ messageId: string }>}
 */
async function sendEnterpriseCancellation(toEmail, data) {
  console.log(`[STUB] sendEnterpriseCancellation → to: ${toEmail}, subject: "Enterprise Subscription Cancelled", template: enterprise-cancellation`, data);
  return { MessageId: `stub-${Date.now()}` };
}

/**
 * Send app approval notification (stub).
 * @param {string} toEmail
 * @param {{ userName: string, appName: string, appSlug: string }} data
 * @returns {Promise<{ messageId: string }>}
 */
async function sendAppApproval(toEmail, data) {
  console.log(`[STUB] sendAppApproval → to: ${toEmail}, subject: "App Approved", template: app-approved`, data);
  return { MessageId: `stub-${Date.now()}` };
}

/**
 * Send app rejection notification (stub).
 * @param {string} toEmail
 * @param {{ userName: string, appName: string, reviewerNotes: string }} data
 * @returns {Promise<{ messageId: string }>}
 */
async function sendAppRejection(toEmail, data) {
  console.log(`[STUB] sendAppRejection → to: ${toEmail}, subject: "App Submission Update", template: app-rejected`, data);
  return { MessageId: `stub-${Date.now()}` };
}

/**
 * Send weekly usage summary (stub).
 * @param {string} toEmail
 * @param {{ userName: string, computeHours: number, storageUsedGB: number, sessionsLaunched: number, weekStartDate: string, weekEndDate: string }} data
 * @returns {Promise<{ messageId: string }>}
 */
async function sendWeeklyUsageSummary(toEmail, data) {
  console.log(`[STUB] sendWeeklyUsageSummary → to: ${toEmail}, subject: "Weekly Usage Summary", template: weekly-usage-summary`, data);
  return { MessageId: `stub-${Date.now()}` };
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
  // Stubs for functions exposed by the real service for testing
  loadTemplate: (name) => `<!-- stub template: ${name} -->`,
  renderTemplate: (html, data) => html,
  safeSend: async (toEmail, subject, htmlBody, templateName) => {
    console.log(`[STUB] safeSend → to: ${toEmail}, subject: "${subject}", template: ${templateName}`);
    return { MessageId: `stub-${Date.now()}` };
  },
};
