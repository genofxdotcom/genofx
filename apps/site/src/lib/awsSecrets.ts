/**
 * AWS Secrets - Now loaded from backend (genofx-service)
 * This file now only handles local caching
 */

// Cache secrets in memory for the session
let secretsCache: Record<string, string> | null = null;
let cacheExpiry: number = 0;
const CACHE_DURATION_MS = 15 * 60 * 1000; // 15 minutes

/**
 * Check if cached secrets are still valid
 */
function isCacheValid(): boolean {
  return secretsCache !== null && Date.now() < cacheExpiry;
}

/**
 * Get secrets from backend (configLoader handles this)
 * For backwards compatibility, this is a stub
 */
async function getSecrets(): Promise<Record<string, string>> {
  // Return cached secrets if valid
  if (isCacheValid() && secretsCache) {
    console.log('[Secrets] Returning cached secrets');
    return secretsCache;
  }

  console.log('[Secrets] Use configLoader.loadConfig() to get config from backend');
  return {};
}

/**
 * Clear the secrets cache
 */
export function clearSecretsCache() {
  secretsCache = null;
  cacheExpiry = 0;
  console.log('[Secrets] Cache cleared');
}

/**
 * Get a single secret value (stub)
 */
async function getSecret(key: string): Promise<string> {
  console.log('[Secrets] Use configLoader.loadConfig() instead of getSecret()');
  return '';
}

/**
 * Prefetch secrets into cache (stub)
 */
async function prefetchSecrets(): Promise<void> {
  console.log('[Secrets] Prefetch not needed - config loaded from backend');
}

