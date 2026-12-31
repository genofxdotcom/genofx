/**
 * Retry Policy Utilities
 * 
 * Configurable retry logic with exponential backoff and jitter
 * for resilient node execution.
 */

const DEFAULT_RETRY_CONFIG = {
    maxRetries: 3,
    baseDelay: 1000, // 1 second
    maxDelay: 30000, // 30 seconds
    backoffMultiplier: 2,
    useJitter: true
};

/**
 * Calculate delay for a given retry attempt
 */
function calculateDelay(attempt, config = DEFAULT_RETRY_CONFIG) {
    const { baseDelay, maxDelay, backoffMultiplier, useJitter } = { ...DEFAULT_RETRY_CONFIG, ...config };

    let delay = baseDelay * Math.pow(backoffMultiplier, attempt);
    delay = Math.min(delay, maxDelay);

    if (useJitter) {
        // Add random jitter ±25%
        const jitter = delay * 0.25 * (Math.random() * 2 - 1);
        delay = Math.max(0, delay + jitter);
    }

    return Math.floor(delay);
}

/**
 * Sleep for a given number of milliseconds
 */
function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Execute a function with retry logic
 */
async function withRetry(fn, config = {}) {
    const { maxRetries, ...rest } = { ...DEFAULT_RETRY_CONFIG, ...config };
    let lastError;

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
        try {
            return await fn();
        } catch (error) {
            lastError = error;

            // Check if error is retryable
            if (!isRetryable(error)) {
                throw error;
            }

            if (attempt < maxRetries) {
                const delay = calculateDelay(attempt, rest);
                console.log(`[Retry] Attempt ${attempt + 1}/${maxRetries + 1} failed, retrying in ${delay}ms...`);
                await sleep(delay);
            }
        }
    }

    throw lastError;
}

/**
 * Determine if an error is retryable
 */
function isRetryable(error) {
    // Network errors
    if (error.code === 'ECONNRESET' || error.code === 'ETIMEDOUT' || error.code === 'ECONNREFUSED') {
        return true;
    }

    // HTTP status codes that are retryable
    if (error.statusCode) {
        const retryableStatuses = [408, 429, 500, 502, 503, 504];
        return retryableStatuses.includes(error.statusCode);
    }

    // AWS throttling
    if (error.code === 'ProvisionedThroughputExceededException' ||
        error.code === 'ThrottlingException' ||
        error.code === 'TooManyRequestsException') {
        return true;
    }

    // Lambda specific
    if (error.code === 'ServiceException' || error.code === 'EC2ThrottledException') {
        return true;
    }

    return false;
}

/**
 * Get retry config for a specific node type
 */
function getNodeRetryConfig(nodeType, customConfig = {}) {
    const NODE_RETRY_CONFIGS = {
        'http': { maxRetries: 3, baseDelay: 1000 },
        'webhook': { maxRetries: 2, baseDelay: 500 },
        'database': { maxRetries: 5, baseDelay: 500 },
        'email': { maxRetries: 2, baseDelay: 2000 },
        'delay': { maxRetries: 0 }, // No retries for delay nodes
        'function': { maxRetries: 1, baseDelay: 100 },
        'condition': { maxRetries: 0 }, // No retries for conditions
        'default': DEFAULT_RETRY_CONFIG
    };

    const baseConfig = NODE_RETRY_CONFIGS[nodeType] || NODE_RETRY_CONFIGS['default'];
    return { ...baseConfig, ...customConfig };
}

module.exports = {
    DEFAULT_RETRY_CONFIG,
    calculateDelay,
    sleep,
    withRetry,
    isRetryable,
    getNodeRetryConfig
};
