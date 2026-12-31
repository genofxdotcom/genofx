/**
 * Centralized Environment Configuration
 * Sprint C: Infrastructure Improvements
 * 
 * Consolidates all environment variables with validation and type safety
 */

// Environment type
export type Environment = 'development' | 'staging' | 'production' | 'test';

// Configuration interface
interface Config {
  // Environment
  env: Environment;
  isDevelopment: boolean;
  isProduction: boolean;
  isStaging: boolean;
  isTest: boolean;
  
  // Server
  port: number;
  host: string;
  apiUrl: string;
  
  // Database
  database: {
    host: string;
    port: number;
    name: string;
    user: string;
    password: string;
    ssl: boolean;
    connectionLimit: number;
    acquireTimeout: number;
    waitForConnections: boolean;
    queueLimit: number;
  };
  
  // Valkey/Redis
  valkey: {
    host: string;
    port: number;
    password?: string;
    maxRetriesPerRequest: number;
    enableReadyCheck: boolean;
    connectTimeout: number;
  };
  
  // JWT
  jwt: {
    secret: string;
    expiresIn: string;
    refreshExpiresIn: string;
  };
  
  // AWS
  aws: {
    region: string;
    accessKeyId?: string;
    secretAccessKey?: string;
    s3Bucket?: string;
  };
  
  // Security
  security: {
    corsOrigins: string[];
    rateLimitWindow: number;
    rateLimitMax: number;
    bcryptRounds: number;
  };
  
  // Monitoring
  monitoring: {
    enabled: boolean;
    logLevel: 'error' | 'warn' | 'info' | 'debug';
    sentryDsn?: string;
  };
  
  // Feature Flags
  features: {
    enableCache: boolean;
    enableMetrics: boolean;
    enableHealthChecks: boolean;
  };
}

/**
 * Parse environment variable with fallback
 */
function getEnv(key: string, fallback: string = ''): string {
  return process.env[key] || fallback;
}

/**
 * Parse integer from environment variable
 */
function getEnvInt(key: string, fallback: number): number {
  const value = process.env[key];
  return value ? parseInt(value, 10) : fallback;
}

/**
 * Parse boolean from environment variable
 */
function getEnvBool(key: string, fallback: boolean = false): boolean {
  const value = process.env[key];
  if (!value) return fallback;
  return value.toLowerCase() === 'true' || value === '1';
}

/**
 * Parse array from comma-separated environment variable
 */
function getEnvArray(key: string, fallback: string[] = []): string[] {
  const value = process.env[key];
  return value ? value.split(',').map(v => v.trim()) : fallback;
}

/**
 * Validate required environment variables
 */
function validateConfig(): void {
  const required = [
    'DB_HOST',
    'DB_USER',
    'DB_PASSWORD',
    'DB_NAME',
    'JWT_SECRET',
  ];
  
  const missing = required.filter(key => !process.env[key]);
  
  if (missing.length > 0) {
    throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  }
}

/**
 * Build configuration from environment variables
 */
function buildConfig(): Config {
  // Validate first
  if (process.env.NODE_ENV !== 'test') {
    validateConfig();
  }
  
  const env = (getEnv('NODE_ENV', 'development') as Environment);
  
  return {
    // Environment
    env,
    isDevelopment: env === 'development',
    isProduction: env === 'production',
    isStaging: env === 'staging',
    isTest: env === 'test',
    
    // Server
    port: getEnvInt('PORT', 8080),
    host: getEnv('HOST', '0.0.0.0'),
    apiUrl: getEnv('API_URL', `http://localhost:${getEnvInt('PORT', 8080)}`),
    
    // Database
    database: {
      host: getEnv('DB_HOST', 'localhost'),
      port: getEnvInt('DB_PORT', 3306),
      name: getEnv('DB_NAME', 'genofx'),
      user: getEnv('DB_USER', 'root'),
      password: getEnv('DB_PASSWORD', ''),
      ssl: getEnvBool('DB_SSL', false),
      connectionLimit: getEnvInt('DB_CONNECTION_LIMIT', 10),
      acquireTimeout: getEnvInt('DB_ACQUIRE_TIMEOUT', 30000),
      waitForConnections: getEnvBool('DB_WAIT_FOR_CONNECTIONS', true),
      queueLimit: getEnvInt('DB_QUEUE_LIMIT', 0),
    },
    
    // Valkey/Redis
    valkey: {
      host: getEnv('VALKEY_HOST', getEnv('REDIS_HOST', 'localhost')),
      port: getEnvInt('VALKEY_PORT', getEnvInt('REDIS_PORT', 6379)),
      password: getEnv('VALKEY_PASSWORD', getEnv('REDIS_PASSWORD')),
      maxRetriesPerRequest: getEnvInt('VALKEY_MAX_RETRIES', 3),
      enableReadyCheck: getEnvBool('VALKEY_READY_CHECK', true),
      connectTimeout: getEnvInt('VALKEY_CONNECT_TIMEOUT', 10000),
    },
    
    // JWT
    jwt: {
      secret: getEnv('JWT_SECRET', 'your-secret-key-change-in-production'),
      expiresIn: getEnv('JWT_EXPIRES_IN', '7d'),
      refreshExpiresIn: getEnv('JWT_REFRESH_EXPIRES_IN', '30d'),
    },
    
    // AWS
    aws: {
      region: getEnv('AWS_REGION', 'us-east-1'),
      accessKeyId: getEnv('AWS_ACCESS_KEY_ID'),
      secretAccessKey: getEnv('AWS_SECRET_ACCESS_KEY'),
      s3Bucket: getEnv('AWS_S3_BUCKET'),
    },
    
    // Security
    security: {
      corsOrigins: getEnvArray('CORS_ORIGINS', ['http://localhost:5173', 'http://localhost:8080']),
      rateLimitWindow: getEnvInt('RATE_LIMIT_WINDOW_MS', 15 * 60 * 1000), // 15 minutes
      rateLimitMax: getEnvInt('RATE_LIMIT_MAX', 100),
      bcryptRounds: getEnvInt('BCRYPT_ROUNDS', 10),
    },
    
    // Monitoring
    monitoring: {
      enabled: getEnvBool('MONITORING_ENABLED', env === 'production'),
      logLevel: (getEnv('LOG_LEVEL', 'info') as 'error' | 'warn' | 'info' | 'debug'),
      sentryDsn: getEnv('SENTRY_DSN'),
    },
    
    // Feature Flags
    features: {
      enableCache: getEnvBool('FEATURE_CACHE', true),
      enableMetrics: getEnvBool('FEATURE_METRICS', env === 'production'),
      enableHealthChecks: getEnvBool('FEATURE_HEALTH_CHECKS', true),
    },
  };
}

// Export singleton config instance
export const config = buildConfig();

// Export helper to reload config (for testing)
export function reloadConfig(): Config {
  return buildConfig();
}

// Log configuration on startup (masking sensitive data)
export function logConfig(): void {
  const safeConfig = {
    ...config,
    database: {
      ...config.database,
      password: '***MASKED***',
    },
    jwt: {
      ...config.jwt,
      secret: '***MASKED***',
    },
    valkey: {
      ...config.valkey,
      password: config.valkey.password ? '***MASKED***' : undefined,
    },
    aws: {
      ...config.aws,
      secretAccessKey: config.aws.secretAccessKey ? '***MASKED***' : undefined,
    },
  };
  
  console.log('🔧 Configuration loaded:', JSON.stringify(safeConfig, null, 2));
}
