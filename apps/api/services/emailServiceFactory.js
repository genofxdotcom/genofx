/**
 * Email Service Factory
 * Returns the real SES email service or the console-logging stub based on environment.
 *
 * When AWS_ACCESS_KEY_ID is set → uses real SES (emailTemplateService)
 * When AWS_ACCESS_KEY_ID is NOT set → uses stub (emailTemplateServiceStub)
 *
 * Usage:
 *   const emailService = require('./emailServiceFactory');
 *   await emailService.sendSessionLimitWarning('user@example.com', { active: 1, max: 1 });
 */

const { log } = require('../utils/logger');

let service;

/**
 * Create and return the appropriate email service based on environment.
 * @returns {object} Email service with send* functions
 */
function createEmailService() {
  if (process.env.AWS_ACCESS_KEY_ID) {
    log.info('[EmailFactory] Using REAL SES email service (AWS credentials detected)');
    return require('./emailTemplateService');
  }

  log.info('[EmailFactory] Using STUB email service (no AWS credentials — local development mode)');
  return require('./emailTemplateServiceStub');
}

// Singleton — initialize once on first require
if (!service) {
  service = createEmailService();
}

module.exports = service;
