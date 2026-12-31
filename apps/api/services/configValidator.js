/**
 * Configuration Validator Service
 * 
 * Validates AI Agent Lambda configuration on server startup.
 * Ensures all required environment variables and Lambda functions are configured.
 */

const { log } = require('../utils/logger');
const lambdaRouterService = require('./lambdaRouterService');
const aiModelCreditService = require('./aiModelCreditService');

/**
 * Validate all AI Agent configuration
 * @throws {Error} If critical configuration is missing
 */
function validateConfiguration() {
  log.info('[configValidator] Starting configuration validation');

  // Validate Lambda router configuration
  const lambdaValidation = lambdaRouterService.validateConfiguration();
  if (!lambdaValidation.valid) {
    const errors = lambdaValidation.errors.join('; ');
    log.error('[configValidator] Lambda configuration invalid', { errors });
    throw new Error(`Lambda configuration invalid: ${errors}`);
  }

  log.info('[configValidator] Lambda configuration valid', {
    models: lambdaValidation.models,
    creditRates: lambdaValidation.creditRates,
    freeLimits: lambdaValidation.freeLimits,
  });

  // Validate credit service configuration
  const creditValidation = aiModelCreditService.validateConfiguration();
  if (!creditValidation.valid) {
    const errors = creditValidation.errors.join('; ');
    log.error('[configValidator] Credit service configuration invalid', { errors });
    throw new Error(`Credit service configuration invalid: ${errors}`);
  }

  log.info('[configValidator] Credit service configuration valid', {
    models: creditValidation.models,
  });

  // Validate environment variables
  const requiredEnvVars = [
    'AWS_REGION',
    'AWS_ACCESS_KEY_ID',
    'AWS_SECRET_ACCESS_KEY',
    'LAMBDA_FUNCTION_GPT4',
    'LAMBDA_FUNCTION_CLAUDE',
    'LAMBDA_FUNCTION_LLAMA',
    'CREDIT_RATE_GPT4',
    'CREDIT_RATE_CLAUDE',
    'CREDIT_RATE_LLAMA',
    'FREE_LIMIT_GPT4',
    'FREE_LIMIT_CLAUDE',
    'FREE_LIMIT_LLAMA',
  ];

  const missingVars = requiredEnvVars.filter(v => !process.env[v]);
  if (missingVars.length > 0) {
    log.warn('[configValidator] Missing environment variables', {
      missing: missingVars,
      note: 'These will use default values',
    });
  }

  log.info('[configValidator] Configuration validation complete', {
    lambdaModels: lambdaValidation.models,
    creditModels: creditValidation.models,
  });

  return {
    valid: true,
    lambdaModels: lambdaValidation.models,
    creditModels: creditValidation.models,
    creditRates: lambdaValidation.creditRates,
    freeLimits: lambdaValidation.freeLimits,
  };
}

module.exports = {
  validateConfiguration,
};
