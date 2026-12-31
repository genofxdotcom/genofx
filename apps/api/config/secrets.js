/**
 * Secrets Manager Integration
 * AWS Secrets Manager / Azure Key Vault abstraction layer
 * Loads secrets at runtime with fallback to environment variables
 */

const { SecretsManagerClient, GetSecretValueCommand } = require('@aws-sdk/client-secrets-manager');

// Azure imports are optional - only loaded if provider is 'azure'
let SecretClient, DefaultAzureCredential;
try {
  ({ SecretClient } = require('@azure/keyvault-secrets'));
  ({ DefaultAzureCredential } = require('@azure/identity'));
} catch (e) {
  // Azure SDK not installed - will fail if provider is 'azure'
}

class SecretsManager {
  constructor(config = {}) {
    this.environment = process.env.NODE_ENV || 'development';
    this.provider = config.provider || process.env.SECRETS_PROVIDER || 'env';
    this.region = config.region || process.env.AWS_REGION || 'us-east-1';
    this.secrets = {};
    this.refreshInterval = config.refreshInterval || 3600000; // 1 hour
    this.isInitialized = false;
    this.initPromise = null;

    // Cache refresh timer
    this._refreshTimer = null;

    // Initialize based on provider
    if (this.provider === 'aws') {
      this.secretsClient = new SecretsManagerClient({ region: this.region });
    } else if (this.provider === 'azure') {
      const vaultUrl = process.env.AZURE_KEY_VAULT_URL;
      if (!vaultUrl) {
        throw new Error('AZURE_KEY_VAULT_URL environment variable required for Azure');
      }
      this.secretsClient = new SecretClient(vaultUrl, new DefaultAzureCredential());
    }
  }

  /**
   * Initialize secrets - loads all required secrets at startup
   */
  async initialize() {
    if (this.isInitialized) return;
    if (this.initPromise) return this.initPromise;

    this.initPromise = this._performInitialization();
    await this.initPromise;
    return;
  }

  async _performInitialization() {
    const requiredSecrets = [
      'database/url',
      'redis/url',
      'oauth/client-secret',
      'jwt/secret',
      'encryption/key',
      'sendgrid/api-key',
      'twilio/auth-token',
      'aws/access-key-id',
      'aws/secret-access-key',
      'notification/signing-secret',
    ];

    console.log(`[SecretsManager] Initializing from provider: ${this.provider}`);

    for (const secretName of requiredSecrets) {
      try {
        const value = await this._loadSecret(secretName);
        if (!value) {
          throw new Error(`Secret ${secretName} not found`);
        }
        // Store using underscore separator instead of slash for env compat
        const key = secretName.replace(/\//g, '_').toUpperCase();
        this.secrets[key] = value;
      } catch (err) {
        const envKey = secretName.replace(/\//g, '_').toUpperCase();
        const envValue = process.env[envKey];

        if (!envValue && this.environment === 'production') {
          throw new Error(
            `[CRITICAL] Secret ${secretName} not found and no fallback in production`
          );
        }

        if (envValue) {
          console.warn(`[SecretsManager] Fallback to env var for ${secretName}`);
          this.secrets[envKey] = envValue;
        } else {
          console.warn(
            `[SecretsManager] Secret ${secretName} not found; proceeding with warning`
          );
        }
      }
    }

    // Setup auto-refresh in non-development environments
    if (this.environment !== 'development') {
      this._scheduleRefresh();
    }

    this.isInitialized = true;
    console.log('[SecretsManager] Initialization complete');
  }

  /**
   * Load a single secret based on provider
   */
  async _loadSecret(secretName) {
    if (this.provider === 'aws') {
      return this._loadSecretAWS(secretName);
    } else if (this.provider === 'azure') {
      return this._loadSecretAzure(secretName);
    } else {
      // Fallback to environment variables
      const envKey = secretName.replace(/\//g, '_').toUpperCase();
      return process.env[envKey] || null;
    }
  }

  /**
   * Load secret from AWS Secrets Manager
   */
  async _loadSecretAWS(secretName) {
    try {
      const params = {
        SecretId: `genofx/${this.environment}/${secretName}`,
      };

      const command = new GetSecretValueCommand(params);
      const data = await this.secretsClient.send(command);

      if (data.SecretString) {
        try {
          return JSON.parse(data.SecretString).value;
        } catch (e) {
          return data.SecretString;
        }
      }
      return data.SecretBinary ? Buffer.from(data.SecretBinary, 'base64').toString('utf8') : null;
    } catch (err) {
      console.error(`[SecretsManager] Failed to load AWS secret ${secretName}:`, err.message);
      throw err;
    }
  }

  /**
   * Load secret from Azure Key Vault
   */
  async _loadSecretAzure(secretName) {
    try {
      // Azure uses dashes instead of slashes
      const vaultSecretName = secretName.replace(/\//g, '-');
      const secret = await this.secretsClient.getSecret(vaultSecretName);
      return secret.value;
    } catch (err) {
      console.error(`[SecretsManager] Failed to load Azure secret ${secretName}:`, err.message);
      throw err;
    }
  }

  /**
   * Get a secret by name
   */
  get(secretName) {
    if (!this.isInitialized) {
      throw new Error('SecretsManager not initialized. Call initialize() first.');
    }

    const key = secretName.replace(/\//g, '_').toUpperCase();
    return this.secrets[key];
  }

  /**
   * Get secret with fallback value if missing (non-critical)
   */
  getOptional(secretName, defaultValue = null) {
    if (!this.isInitialized) {
      return defaultValue;
    }

    const key = secretName.replace(/\//g, '_').toUpperCase();
    return this.secrets[key] || defaultValue;
  }

  /**
   * Check if secret exists
   */
  has(secretName) {
    if (!this.isInitialized) return false;
    const key = secretName.replace(/\//g, '_').toUpperCase();
    return key in this.secrets;
  }

  /**
   * Refresh secrets (periodic update)
   */
  async refresh() {
    console.log('[SecretsManager] Refreshing secrets...');
    // Clear existing secrets to force reload
    this.secrets = {};
    await this._performInitialization();
  }

  /**
   * Schedule periodic refresh
   */
  _scheduleRefresh() {
    if (this._refreshTimer) clearInterval(this._refreshTimer);

    this._refreshTimer = setInterval(() => {
      this.refresh().catch(err => {
        console.error('[SecretsManager] Failed to refresh secrets:', err.message);
      });
    }, this.refreshInterval);

    this._refreshTimer.unref(); // Don't keep process alive for refresh
  }

  /**
   * Cleanup
   */
  destroy() {
    if (this._refreshTimer) {
      clearInterval(this._refreshTimer);
    }
  }

  /**
   * Validation: Check all required secrets are loaded
   */
  validateLoaded() {
    if (!this.isInitialized) {
      throw new Error('SecretsManager not initialized');
    }

    const required = [
      'DATABASE_URL',
      'REDIS_URL',
      'OAUTH_CLIENT_SECRET',
      'JWT_SECRET',
      'ENCRYPTION_KEY',
    ];

    const missing = required.filter(key => !this.secrets[key]);
    if (missing.length > 0) {
      throw new Error(`Missing critical secrets: ${missing.join(', ')}`);
    }
  }

  /**
   * Export secrets as object (for passing to services)
   * Only includes non-sensitive metadata
   */
  getMetadata() {
    return {
      provider: this.provider,
      environment: this.environment,
      region: this.region,
      initialized: this.isInitialized,
      loadedSecretCount: Object.keys(this.secrets).length,
    };
  }
}

/**
 * Singleton instance
 */
let instance = null;

const getSecretsManager = async () => {
  if (!instance) {
    instance = new SecretsManager({
      provider: process.env.SECRETS_PROVIDER,
      region: process.env.AWS_REGION,
      refreshInterval: parseInt(process.env.SECRETS_REFRESH_INTERVAL || '3600000'),
    });

    await instance.initialize();
    instance.validateLoaded();
  }

  return instance;
};

module.exports = { SecretsManager, getSecretsManager };
