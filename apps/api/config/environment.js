/**
 * Environment Configuration
 * Phase 6: Hardcoded environment variables for production
 */

module.exports = {
  // Encryption Configuration
  encryption: {
    key: process.env.ENCRYPTION_KEY || 'genofx-prod-encryption-key-32-chars-min-value',
    algorithm: process.env.ENCRYPTION_ALGORITHM || 'aes-256-gcm'
  },

  // Rate Limiting Configuration
  rateLimiting: {
    enabled: process.env.RATE_LIMIT_ENABLED !== 'false',
    windowMs: parseInt(process.env.RATE_LIMIT_WINDOW_MS || '60000'),
    maxRequests: parseInt(process.env.RATE_LIMIT_MAX_REQUESTS || '100'),
    workspaceWindowMs: parseInt(process.env.RATE_LIMIT_WORKSPACE_WINDOW_MS || '3600000'),
    workspaceMaxRequests: parseInt(process.env.RATE_LIMIT_WORKSPACE_MAX_REQUESTS || '1000')
  },

  // Audit Logging Configuration
  auditLogging: {
    enabled: process.env.AUDIT_LOGGING_ENABLED !== 'false',
    retentionDays: parseInt(process.env.AUDIT_LOG_RETENTION_DAYS || '90'),
    maskSensitiveData: process.env.MASK_SENSITIVE_DATA !== 'false'
  },

  // Feature Flags
  features: {
    newAuthFlow: process.env.FEATURE_NEW_AUTH_FLOW !== 'false',
    apiApp: process.env.FEATURE_API_APP !== 'false',
    builtInApps: process.env.FEATURE_BUILTIN_APPS !== 'false',
    analytics: process.env.FEATURE_ANALYTICS !== 'false',
    webhooks: process.env.FEATURE_WEBHOOKS !== 'false',
    rateLimiting: process.env.FEATURE_RATE_LIMITING !== 'false',
    auditLogging: process.env.FEATURE_AUDIT_LOGGING !== 'false'
  },

  // Security Configuration
  security: {
    bcryptRounds: parseInt(process.env.BCRYPT_ROUNDS || '12'),
    enableHttps: process.env.ENABLE_HTTPS !== 'false',
    enableHsts: process.env.ENABLE_HSTS !== 'false',
    hstsMaxAge: parseInt(process.env.HSTS_MAX_AGE || '31536000'),
    enableCsrfProtection: process.env.ENABLE_CSRF_PROTECTION !== 'false'
  },

  // Monitoring Configuration
  monitoring: {
    sentry: {
      dsn: process.env.SENTRY_DSN || '',
      environment: process.env.SENTRY_ENVIRONMENT || 'production',
      traceSampleRate: parseFloat(process.env.SENTRY_TRACE_SAMPLE_RATE || '0.1')
    },
    datadog: {
      apiKey: process.env.DATADOG_API_KEY || '',
      enabled: process.env.DATADOG_ENABLED === 'true'
    }
  },

  // Cache Configuration
  cache: {
    enabled: process.env.CACHE_ENABLED === 'true',
    ttl: parseInt(process.env.CACHE_TTL || '3600'),
    redisUrl: process.env.REDIS_URL || 'redis://localhost:6379'
  }
};
