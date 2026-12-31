/**
 * Credential Validator Service
 * Validates API credentials for social platforms and OAuth providers
 * Makes test API calls to verify credentials are valid
 * Implements retry logic with exponential backoff
 * Caches validation results for 5 minutes
 */

const axios = require('axios');
const redis = require('redis');
const crypto = require('crypto');

// Initialize Redis client for caching
let redisClient = null;

/**
 * Initialize Redis client for caching
 */
async function initializeRedis() {
  if (!redisClient) {
    try {
      redisClient = redis.createClient({
        host: process.env.REDIS_HOST || 'localhost',
        port: process.env.REDIS_PORT || 6379,
        password: process.env.REDIS_PASSWORD || undefined,
        socket: {
          reconnectStrategy: (retries) => {
            if (retries > 3) {
              return new Error('Redis max retries exceeded');
            }
            return retries * 50;
          },
          connectTimeout: 5000,
        },
      });

      redisClient.on('error', (err) => {
        console.warn('Redis client error:', err.message);
      });

      // Don't wait for connection, just set it up
      redisClient.connect().catch((err) => {
        console.warn('Failed to connect to Redis:', err.message);
        redisClient = null;
      });
    } catch (err) {
      console.warn('Failed to create Redis client:', err.message);
      redisClient = null;
    }
  }
  return redisClient;
}

/**
 * Generate cache key for validation result
 */
function generateCacheKey(platform, credentialHash) {
  return `validation:${platform}:${credentialHash}`;
}

/**
 * Hash credentials for cache key
 */
function hashCredentials(credentials) {
  const credentialString = JSON.stringify(credentials);
  return crypto.createHash('sha256').update(credentialString).digest('hex');
}

/**
 * Retry logic with exponential backoff
 */
async function retryWithBackoff(fn, maxRetries = 3, initialDelay = 1000) {
  let lastError;
  for (let attempt = 0; attempt < maxRetries; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      if (attempt < maxRetries - 1) {
        const delay = initialDelay * Math.pow(2, attempt);
        await new Promise((resolve) => setTimeout(resolve, delay));
      }
    }
  }
  throw lastError;
}

/**
 * Create axios instance with timeout
 */
function createAxiosInstance(timeout = 10000) {
  return axios.create({
    timeout,
    validateStatus: () => true, // Don't throw on any status code
  });
}

/**
 * Validate Instagram credentials
 * Tests with GET /me endpoint
 */
async function validateInstagramCredentials(credentials) {
  const { accessToken } = credentials;

  if (!accessToken) {
    return {
      valid: false,
      error: 'MISSING_ACCESS_TOKEN',
      message: 'Access token is required for Instagram',
    };
  }

  try {
    const client = createAxiosInstance();
    const response = await retryWithBackoff(async () => {
      return client.get('https://graph.instagram.com/me', {
        params: { access_token: accessToken, fields: 'id,username' },
      });
    });

    if (response.status === 200 && response.data.id) {
      return {
        valid: true,
        message: 'Instagram credentials are valid',
        accountId: response.data.id,
        accountName: response.data.username,
      };
    }

    if (response.status === 401 || response.data.error?.code === 190) {
      return {
        valid: false,
        error: 'INVALID_TOKEN',
        message: 'Instagram access token is invalid or expired',
      };
    }

    if (response.status === 429) {
      return {
        valid: false,
        error: 'RATE_LIMITED',
        message: 'Instagram API rate limit exceeded during validation',
      };
    }

    return {
      valid: false,
      error: 'VALIDATION_FAILED',
      message: response.data.error?.message || 'Failed to validate Instagram credentials',
    };
  } catch (error) {
    if (error.code === 'ECONNABORTED') {
      return {
        valid: false,
        error: 'TIMEOUT',
        message: 'Instagram validation timed out after 10 seconds',
      };
    }
    return {
      valid: false,
      error: 'NETWORK_ERROR',
      message: `Network error during Instagram validation: ${error.message}`,
    };
  }
}

/**
 * Validate Facebook credentials
 * Tests with GET /me endpoint
 */
async function validateFacebookCredentials(credentials) {
  const { accessToken } = credentials;

  if (!accessToken) {
    return {
      valid: false,
      error: 'MISSING_ACCESS_TOKEN',
      message: 'Access token is required for Facebook',
    };
  }

  try {
    const client = createAxiosInstance();
    const response = await retryWithBackoff(async () => {
      return client.get('https://graph.facebook.com/me', {
        params: { access_token: accessToken, fields: 'id,name' },
      });
    });

    if (response.status === 200 && response.data.id) {
      return {
        valid: true,
        message: 'Facebook credentials are valid',
        accountId: response.data.id,
        accountName: response.data.name,
      };
    }

    if (response.status === 401 || response.data.error?.code === 190) {
      return {
        valid: false,
        error: 'INVALID_TOKEN',
        message: 'Facebook access token is invalid or expired',
      };
    }

    if (response.status === 429) {
      return {
        valid: false,
        error: 'RATE_LIMITED',
        message: 'Facebook API rate limit exceeded during validation',
      };
    }

    return {
      valid: false,
      error: 'VALIDATION_FAILED',
      message: response.data.error?.message || 'Failed to validate Facebook credentials',
    };
  } catch (error) {
    if (error.code === 'ECONNABORTED') {
      return {
        valid: false,
        error: 'TIMEOUT',
        message: 'Facebook validation timed out after 10 seconds',
      };
    }
    return {
      valid: false,
      error: 'NETWORK_ERROR',
      message: `Network error during Facebook validation: ${error.message}`,
    };
  }
}

/**
 * Validate LinkedIn credentials
 * Tests with GET /me endpoint
 */
async function validateLinkedInCredentials(credentials) {
  const { accessToken } = credentials;

  if (!accessToken) {
    return {
      valid: false,
      error: 'MISSING_ACCESS_TOKEN',
      message: 'Access token is required for LinkedIn',
    };
  }

  try {
    const client = createAxiosInstance();
    const response = await retryWithBackoff(async () => {
      return client.get('https://api.linkedin.com/v2/me', {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
    });

    if (response.status === 200 && response.data.id) {
      return {
        valid: true,
        message: 'LinkedIn credentials are valid',
        accountId: response.data.id,
      };
    }

    if (response.status === 401) {
      return {
        valid: false,
        error: 'INVALID_TOKEN',
        message: 'LinkedIn access token is invalid or expired',
      };
    }

    if (response.status === 429) {
      return {
        valid: false,
        error: 'RATE_LIMITED',
        message: 'LinkedIn API rate limit exceeded during validation',
      };
    }

    return {
      valid: false,
      error: 'VALIDATION_FAILED',
      message: response.data.message || 'Failed to validate LinkedIn credentials',
    };
  } catch (error) {
    if (error.code === 'ECONNABORTED') {
      return {
        valid: false,
        error: 'TIMEOUT',
        message: 'LinkedIn validation timed out after 10 seconds',
      };
    }
    return {
      valid: false,
      error: 'NETWORK_ERROR',
      message: `Network error during LinkedIn validation: ${error.message}`,
    };
  }
}

/**
 * Validate TikTok credentials
 * Tests with GET /user/info endpoint
 */
async function validateTikTokCredentials(credentials) {
  const { accessToken } = credentials;

  if (!accessToken) {
    return {
      valid: false,
      error: 'MISSING_ACCESS_TOKEN',
      message: 'Access token is required for TikTok',
    };
  }

  try {
    const client = createAxiosInstance();
    const response = await retryWithBackoff(async () => {
      return client.get('https://open.tiktokapis.com/v1/user/info/', {
        headers: { Authorization: `Bearer ${accessToken}` },
        params: { fields: 'open_id,union_id,display_name' },
      });
    });

    if (response.status === 200 && response.data.data?.user?.open_id) {
      return {
        valid: true,
        message: 'TikTok credentials are valid',
        accountId: response.data.data.user.open_id,
        accountName: response.data.data.user.display_name,
      };
    }

    if (response.status === 401) {
      return {
        valid: false,
        error: 'INVALID_TOKEN',
        message: 'TikTok access token is invalid or expired',
      };
    }

    if (response.status === 429) {
      return {
        valid: false,
        error: 'RATE_LIMITED',
        message: 'TikTok API rate limit exceeded during validation',
      };
    }

    return {
      valid: false,
      error: 'VALIDATION_FAILED',
      message: response.data.message || 'Failed to validate TikTok credentials',
    };
  } catch (error) {
    if (error.code === 'ECONNABORTED') {
      return {
        valid: false,
        error: 'TIMEOUT',
        message: 'TikTok validation timed out after 10 seconds',
      };
    }
    return {
      valid: false,
      error: 'NETWORK_ERROR',
      message: `Network error during TikTok validation: ${error.message}`,
    };
  }
}

/**
 * Validate Pinterest credentials
 * Tests with GET /v1/me endpoint
 */
async function validatePinterestCredentials(credentials) {
  const { accessToken } = credentials;

  if (!accessToken) {
    return {
      valid: false,
      error: 'MISSING_ACCESS_TOKEN',
      message: 'Access token is required for Pinterest',
    };
  }

  try {
    const client = createAxiosInstance();
    const response = await retryWithBackoff(async () => {
      return client.get('https://api.pinterest.com/v1/me', {
        params: { access_token: accessToken, fields: 'id,username' },
      });
    });

    if (response.status === 200 && response.data.id) {
      return {
        valid: true,
        message: 'Pinterest credentials are valid',
        accountId: response.data.id,
        accountName: response.data.username,
      };
    }

    if (response.status === 401) {
      return {
        valid: false,
        error: 'INVALID_TOKEN',
        message: 'Pinterest access token is invalid or expired',
      };
    }

    if (response.status === 429) {
      return {
        valid: false,
        error: 'RATE_LIMITED',
        message: 'Pinterest API rate limit exceeded during validation',
      };
    }

    return {
      valid: false,
      error: 'VALIDATION_FAILED',
      message: response.data.message || 'Failed to validate Pinterest credentials',
    };
  } catch (error) {
    if (error.code === 'ECONNABORTED') {
      return {
        valid: false,
        error: 'TIMEOUT',
        message: 'Pinterest validation timed out after 10 seconds',
      };
    }
    return {
      valid: false,
      error: 'NETWORK_ERROR',
      message: `Network error during Pinterest validation: ${error.message}`,
    };
  }
}

/**
 * Validate Threads credentials
 * Tests with GET /me endpoint
 */
async function validateThreadsCredentials(credentials) {
  const { accessToken } = credentials;

  if (!accessToken) {
    return {
      valid: false,
      error: 'MISSING_ACCESS_TOKEN',
      message: 'Access token is required for Threads',
    };
  }

  try {
    const client = createAxiosInstance();
    const response = await retryWithBackoff(async () => {
      return client.get('https://graph.threads.net/me', {
        params: { access_token: accessToken, fields: 'id,username' },
      });
    });

    if (response.status === 200 && response.data.id) {
      return {
        valid: true,
        message: 'Threads credentials are valid',
        accountId: response.data.id,
        accountName: response.data.username,
      };
    }

    if (response.status === 401 || response.data.error?.code === 190) {
      return {
        valid: false,
        error: 'INVALID_TOKEN',
        message: 'Threads access token is invalid or expired',
      };
    }

    if (response.status === 429) {
      return {
        valid: false,
        error: 'RATE_LIMITED',
        message: 'Threads API rate limit exceeded during validation',
      };
    }

    return {
      valid: false,
      error: 'VALIDATION_FAILED',
      message: response.data.error?.message || 'Failed to validate Threads credentials',
    };
  } catch (error) {
    if (error.code === 'ECONNABORTED') {
      return {
        valid: false,
        error: 'TIMEOUT',
        message: 'Threads validation timed out after 10 seconds',
      };
    }
    return {
      valid: false,
      error: 'NETWORK_ERROR',
      message: `Network error during Threads validation: ${error.message}`,
    };
  }
}

/**
 * Validate GitHub token
 * Tests with GET /user endpoint
 */
async function validateGitHubToken(token) {
  if (!token) {
    return {
      valid: false,
      error: 'MISSING_TOKEN',
      message: 'GitHub token is required',
    };
  }

  try {
    const client = createAxiosInstance();
    const response = await retryWithBackoff(async () => {
      return client.get('https://api.github.com/user', {
        headers: { Authorization: `token ${token}` },
      });
    });

    if (response.status === 200 && response.data.id) {
      return {
        valid: true,
        message: 'GitHub token is valid',
        accountId: response.data.id,
        accountName: response.data.login,
      };
    }

    if (response.status === 401) {
      return {
        valid: false,
        error: 'INVALID_TOKEN',
        message: 'GitHub token is invalid or expired',
      };
    }

    if (response.status === 403) {
      return {
        valid: false,
        error: 'INSUFFICIENT_PERMISSIONS',
        message: 'GitHub token does not have required permissions',
      };
    }

    if (response.status === 429) {
      return {
        valid: false,
        error: 'RATE_LIMITED',
        message: 'GitHub API rate limit exceeded during validation',
      };
    }

    return {
      valid: false,
      error: 'VALIDATION_FAILED',
      message: response.data.message || 'Failed to validate GitHub token',
    };
  } catch (error) {
    if (error.code === 'ECONNABORTED') {
      return {
        valid: false,
        error: 'TIMEOUT',
        message: 'GitHub validation timed out after 10 seconds',
      };
    }
    return {
      valid: false,
      error: 'NETWORK_ERROR',
      message: `Network error during GitHub validation: ${error.message}`,
    };
  }
}

/**
 * Validate GitLab token
 * Tests with GET /user endpoint
 */
async function validateGitLabToken(token) {
  if (!token) {
    return {
      valid: false,
      error: 'MISSING_TOKEN',
      message: 'GitLab token is required',
    };
  }

  try {
    const client = createAxiosInstance();
    const response = await retryWithBackoff(async () => {
      return client.get('https://gitlab.com/api/v4/user', {
        headers: { 'PRIVATE-TOKEN': token },
      });
    });

    if (response.status === 200 && response.data.id) {
      return {
        valid: true,
        message: 'GitLab token is valid',
        accountId: response.data.id,
        accountName: response.data.username,
      };
    }

    if (response.status === 401) {
      return {
        valid: false,
        error: 'INVALID_TOKEN',
        message: 'GitLab token is invalid or expired',
      };
    }

    if (response.status === 403) {
      return {
        valid: false,
        error: 'INSUFFICIENT_PERMISSIONS',
        message: 'GitLab token does not have required permissions',
      };
    }

    if (response.status === 429) {
      return {
        valid: false,
        error: 'RATE_LIMITED',
        message: 'GitLab API rate limit exceeded during validation',
      };
    }

    return {
      valid: false,
      error: 'VALIDATION_FAILED',
      message: response.data.message || 'Failed to validate GitLab token',
    };
  } catch (error) {
    if (error.code === 'ECONNABORTED') {
      return {
        valid: false,
        error: 'TIMEOUT',
        message: 'GitLab validation timed out after 10 seconds',
      };
    }
    return {
      valid: false,
      error: 'NETWORK_ERROR',
      message: `Network error during GitLab validation: ${error.message}`,
    };
  }
}

/**
 * Main validate function with caching
 * Validates credentials for any platform
 */
async function validate(platform, credentials) {
  // Initialize Redis for caching (non-blocking)
  initializeRedis().catch((err) => {
    console.warn('Redis initialization failed:', err.message);
  });

  // Generate cache key
  const credentialHash = hashCredentials(credentials);
  const cacheKey = generateCacheKey(platform, credentialHash);

  // Check cache first
  if (redisClient) {
    try {
      const cached = await redisClient.get(cacheKey);
      if (cached) {
        return JSON.parse(cached);
      }
    } catch (err) {
      console.warn('Cache retrieval failed:', err.message);
    }
  }

  // Validate based on platform
  let result;
  switch (platform.toLowerCase()) {
    case 'instagram':
      result = await validateInstagramCredentials(credentials);
      break;
    case 'facebook':
      result = await validateFacebookCredentials(credentials);
      break;
    case 'linkedin':
      result = await validateLinkedInCredentials(credentials);
      break;
    case 'tiktok':
      result = await validateTikTokCredentials(credentials);
      break;
    case 'pinterest':
      result = await validatePinterestCredentials(credentials);
      break;
    case 'threads':
      result = await validateThreadsCredentials(credentials);
      break;
    case 'github':
      result = await validateGitHubToken(credentials.token || credentials.accessToken);
      break;
    case 'gitlab':
      result = await validateGitLabToken(credentials.token || credentials.accessToken);
      break;
    default:
      return {
        valid: false,
        error: 'UNSUPPORTED_PLATFORM',
        message: `Platform '${platform}' is not supported`,
      };
  }

  // Cache the result for 5 minutes
  if (redisClient && result) {
    try {
      await redisClient.setEx(cacheKey, 300, JSON.stringify(result));
    } catch (err) {
      console.warn('Cache storage failed:', err.message);
    }
  }

  return result;
}

module.exports = {
  validate,
  validateInstagramCredentials,
  validateFacebookCredentials,
  validateLinkedInCredentials,
  validateTikTokCredentials,
  validatePinterestCredentials,
  validateThreadsCredentials,
  validateGitHubToken,
  validateGitLabToken,
  initializeRedis,
  generateCacheKey,
  hashCredentials,
};
