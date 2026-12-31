/**
 * Credentials and Configuration Management
 * All secrets and configuration hardcoded in code.
 * Environment variables override only PORT and NODE_ENV.
 * Follows the same pattern as main2/genofx-service/src/config/credentialsManager.js
 */

// Load .env in development (for local PORT override etc.)
try {
  require('dotenv').config();
} catch (e) {
  // dotenv not available - normal in containerized environments
}

class CredentialsManager {
  constructor() {
    const env = process.env;

    // ─────────────────────────────────────────────────────────────────────────
    // Environment Detection
    // ─────────────────────────────────────────────────────────────────────────
    const port = parseInt(env.PORT || '5000', 10);
    // Production when PORT is 5001 (instance) or FRONTEND_URL contains dash.genofx.com
    this.IS_PRODUCTION = port === 5001 || (env.FRONTEND_URL || '').includes('dash.genofx.com');
    this.IS_DEV = !this.IS_PRODUCTION;

    const apiBase = this.IS_PRODUCTION ? 'https://api.genofx.com' : `http://localhost:${port}`;
    const frontendBase = this.IS_PRODUCTION ? 'https://dash.genofx.com' : 'http://localhost:8080';

    // ─────────────────────────────────────────────────────────────────────────
    // Core Configuration — ALL VALUES HARDCODED
    // ─────────────────────────────────────────────────────────────────────────
    this.credentials = {
      // Environment
      environment: {
        NODE_ENV: this.IS_PRODUCTION ? 'production' : 'development',
        IS_PRODUCTION: this.IS_PRODUCTION,
        IS_DEV: this.IS_DEV,
      },

      // Server
      server: {
        PORT: port,
        SESSION_SECRET: process.env.SESSION_SECRET || '',
      },

      // URLs
      urls: {
        API_BASE: apiBase,
        FRONTEND_BASE: frontendBase,
        APP_URL: frontendBase,
        SHARE_URL: this.IS_PRODUCTION ? 'https://share.genofx.com' : 'http://localhost:3001',
        OAUTH_REDIRECT_URI: `${apiBase}/api/oauth/callback`,
        PUBLIC_API_BASE_URL: `${apiBase}/api/v1`,
        WEBHOOK_BASE_URL: `${apiBase}/api/webhooks`,
        FORM_BASE_URL: this.IS_PRODUCTION ? 'https://share.genofx.com/form' : 'http://localhost:3001/form',
        DATABASE_TOOL_URL: `${apiBase}/api/v2/database`,
        LOGO_URL: `${frontendBase}/logo-primary.png`,
      },

      // Application Constants
      app: {
        NAME: 'GenOfX',
        MAIL_FROM_NAME: 'GenOfX',
        MAIL_FROM_EMAIL: 'no-reply@genofx.com',
        MAIL_PROVIDER: 'smtp',
        VERIFICATION_CODE_LENGTH: 6,
        VERIFY_CODE_TTL_MINUTES: 10,
        RESET_CODE_TTL_MINUTES: 10,
      },

      // AWS Configuration
      aws: {
        REGION: 'ap-south-1',
        ACCESS_KEY_ID: process.env.AWS_ACCESS_KEY_ID || '',
        SECRET_ACCESS_KEY: process.env.AWS_SECRET_ACCESS_KEY || '',
        S3_BUCKETS: {
          AVATARS: 'genofx-avatars-production',
          DATABASE_STORAGE: 'genofx-database-storage',
        },
      },

      // Google OAuth
      google: {
        CLIENT_ID: process.env.GOOGLE_CLIENT_ID || '',
        CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET || '',
      },

      // Cloudflare Turnstile
      turnstile: {
        SECRET_KEY: process.env.TURNSTILE_SECRET_KEY || '',
      },

      // PostgreSQL RDS Database
      database: {
        HOST: env.RDS_HOST || 'genofx-postgres-db.ctyqewaumoat.ap-south-1.rds.amazonaws.com',
        PORT: 5432,
        NAME: env.RDS_DATABASE || 'genofx',
        USER: env.RDS_USER || env.RDS_USERNAME || (this.IS_PRODUCTION ? '' : 'postgres'),
        PASSWORD: env.RDS_PASSWORD || (this.IS_PRODUCTION ? '' : 'GenofxSecure2026Prod!'),
        POOL: {
          MAX: 20,
          IDLE_TIMEOUT_MS: 30000,
          CONNECTION_TIMEOUT_MS: 10000,
        },
      },

      // CMS Admin Secret
      cms: {
        ADMIN_SECRET: process.env.CMS_ADMIN_SECRET || '',
      },
    };

    // Log initialization
    this._logInitialization();
  }

  /**
   * Log initialization for debugging
   */
  _logInitialization() {
    console.log('[CredentialsManager] Configuration loaded:', {
      environment: this.credentials.environment.NODE_ENV,
      region: this.credentials.aws.REGION,
      hasAWSKeys: !!(this.credentials.aws.ACCESS_KEY_ID && this.credentials.aws.SECRET_ACCESS_KEY),
      hasRDSHost: !!this.credentials.database.HOST,
      hasGoogleSecret: !!this.credentials.google.CLIENT_SECRET,
      hasTurnstileSecret: !!this.credentials.turnstile.SECRET_KEY,
    });
  }

  /**
   * Get all credentials (for backend use)
   */
  getAll() {
    return this.credentials;
  }

  /**
   * Get server configuration
   */
  getServer() {
    return {
      ...this.credentials.environment,
      ...this.credentials.server,
    };
  }

  /**
   * Get all URLs
   */
  getUrls() {
    return this.credentials.urls;
  }

  /**
   * Get AWS configuration
   */
  getAWS() {
    return this.credentials.aws;
  }

  /**
   * Get database configuration
   */
  getDatabase() {
    return this.credentials.database;
  }

  /**
   * Get Google OAuth configuration
   */
  getGoogle() {
    return this.credentials.google;
  }

  /**
   * Get Turnstile configuration
   */
  getTurnstile() {
    return this.credentials.turnstile;
  }

  /**
   * Validate essential credentials are present
   */
  validate() {
    const required = [
      { name: 'RDS_HOST', value: this.credentials.database.HOST },
      { name: 'RDS_PASSWORD', value: this.credentials.database.PASSWORD },
      { name: 'AWS_ACCESS_KEY_ID', value: this.credentials.aws.ACCESS_KEY_ID },
      { name: 'AWS_SECRET_ACCESS_KEY', value: this.credentials.aws.SECRET_ACCESS_KEY },
      { name: 'GOOGLE_CLIENT_SECRET', value: this.credentials.google.CLIENT_SECRET },
    ];

    const missing = required.filter(r => !r.value).map(r => r.name);

    if (missing.length > 0) {
      console.error('[CredentialsManager] Missing required credentials:', missing);
      return false;
    }

    console.log('[CredentialsManager] ✓ All required credentials present');
    return true;
  }
}

// Singleton instance
const manager = new CredentialsManager();

// ─────────────────────────────────────────────────────────────────────────────
// Populate process.env from hardcoded credentials
// Many modules (authMiddleware, s3Service, etc.) read
// process.env directly. This bridge ensures they receive the correct values
// while still allowing .env overrides.
// ─────────────────────────────────────────────────────────────────────────────
const _c = manager.credentials;

// AWS
process.env.AWS_REGION            = process.env.AWS_REGION            || _c.aws.REGION;
process.env.AWS_ACCESS_KEY_ID     = process.env.AWS_ACCESS_KEY_ID     || _c.aws.ACCESS_KEY_ID;
process.env.AWS_SECRET_ACCESS_KEY = process.env.AWS_SECRET_ACCESS_KEY || _c.aws.SECRET_ACCESS_KEY;

// Google OAuth
process.env.GOOGLE_CLIENT_ID     = process.env.GOOGLE_CLIENT_ID     || _c.google.CLIENT_ID;
process.env.GOOGLE_CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET || _c.google.CLIENT_SECRET;

// Turnstile
process.env.TURNSTILE_SECRET_KEY = process.env.TURNSTILE_SECRET_KEY || _c.turnstile.SECRET_KEY;

// Server / URLs
process.env.SESSION_SECRET = process.env.SESSION_SECRET || _c.server.SESSION_SECRET;
process.env.FRONTEND_URL   = process.env.FRONTEND_URL   || _c.urls.FRONTEND_BASE;
process.env.APP_URL         = process.env.APP_URL         || _c.urls.APP_URL;
process.env.SHARE_URL       = process.env.SHARE_URL       || _c.urls.SHARE_URL;

// Database (RDS)
process.env.RDS_HOST = process.env.RDS_HOST || _c.database.HOST;
process.env.RDS_DATABASE = process.env.RDS_DATABASE || _c.database.NAME;
if (!_c.environment.IS_PRODUCTION) {
  process.env.RDS_USER = process.env.RDS_USER || _c.database.USER;
  process.env.RDS_USERNAME = process.env.RDS_USERNAME || _c.database.USER;
  process.env.RDS_PASSWORD = process.env.RDS_PASSWORD || _c.database.PASSWORD;
}

// Environment
process.env.NODE_ENV = process.env.NODE_ENV || _c.environment.NODE_ENV;

console.log('[CredentialsManager] process.env populated with hardcoded credentials');

module.exports = manager;
