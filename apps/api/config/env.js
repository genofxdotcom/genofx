
/**
 * Configuration Export
 * Uses CredentialsManager singleton for centralized configuration
 */

const credentialsManager = require('./credentialsManager');

// Get all credentials
const creds = credentialsManager.getAll();

// ─────────────────────────────────────────────────────────────────────────
// Re-export as CONFIG for backward compatibility
// ─────────────────────────────────────────────────────────────────────────
const CONFIG = {
  // Environment
  IS_PRODUCTION: creds.environment.IS_PRODUCTION,
  IS_DEV: creds.environment.IS_DEV,
  NODE_ENV: creds.environment.NODE_ENV,

  // Server
  PORT: creds.server.PORT,
  SESSION_SECRET: creds.server.SESSION_SECRET,

  // Base URLs
  API_BASE: creds.urls.API_BASE,
  FRONTEND_BASE: creds.urls.FRONTEND_BASE,

  // Computed URLs
  get APP_URL() {
    return creds.urls.APP_URL;
  },
  get SHARE_URL() {
    return creds.urls.SHARE_URL;
  },
  get API_DOMAIN() {
    return this.API_BASE;
  },
  get FRONTEND_URL() {
    return this.APP_URL;
  },
  get OAUTH_REDIRECT_URI() {
    return creds.urls.OAUTH_REDIRECT_URI;
  },
  get PUBLIC_API_BASE_URL() {
    return creds.urls.PUBLIC_API_BASE_URL;
  },
  get WEBHOOK_BASE_URL() {
    return creds.urls.WEBHOOK_BASE_URL;
  },
  get SHARE_BASE_URL() {
    return creds.urls.FORM_BASE_URL;
  },
  get FORM_BASE_URL() {
    return creds.urls.FORM_BASE_URL;
  },
  get DATABASE_TOOL_URL() {
    return creds.urls.DATABASE_TOOL_URL;
  },
  get LOGO_URL() {
    return creds.urls.LOGO_URL;
  },

  // Application Constants
  APP_NAME: creds.app.NAME,
  MAIL_FROM_NAME: creds.app.MAIL_FROM_NAME,
  MAIL_FROM_EMAIL: creds.app.MAIL_FROM_EMAIL,
  MAIL_PROVIDER: creds.app.MAIL_PROVIDER,
  VERIFICATION_CODE_LENGTH: creds.app.VERIFICATION_CODE_LENGTH,
  VERIFY_CODE_TTL_MINUTES: creds.app.VERIFY_CODE_TTL_MINUTES,
  RESET_CODE_TTL_MINUTES: creds.app.RESET_CODE_TTL_MINUTES,

  // AWS
  AWS_REGION: creds.aws.REGION,
  AWS_ACCESS_KEY_ID: creds.aws.ACCESS_KEY_ID,
  AWS_SECRET_ACCESS_KEY: creds.aws.SECRET_ACCESS_KEY,
  S3_BUCKET_NAME: creds.aws.S3_BUCKETS.AVATARS,
  AWS_S3_BUCKET: creds.aws.S3_BUCKETS.DATABASE_STORAGE,

  // Google OAuth
  GOOGLE_CLIENT_ID: creds.google.CLIENT_ID,
  GOOGLE_CLIENT_SECRET: creds.google.CLIENT_SECRET,

  // PostgreSQL
  RDS_HOST: creds.database.HOST,
  RDS_DATABASE: creds.database.NAME,
  RDS_USER: creds.database.USER,
  RDS_PASSWORD: creds.database.PASSWORD,
};

module.exports = CONFIG;
