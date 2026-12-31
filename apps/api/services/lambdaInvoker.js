/**
 * Lambda Invoker Service
 * 
 * Handles invocation of AWS Lambda functions for AI Agent with:
 * - Error handling for timeouts and failures
 * - Retry logic with exponential backoff (max 3 retries: 1s, 2s, 4s)
 * - Comprehensive logging
 * - Proper error messages and recovery
 */

const { LambdaClient, InvokeCommand } = require('@aws-sdk/client-lambda');
const { log: logger } = require('../utils/logger');

// Initialize Lambda client
const lambda = new LambdaClient({
  region: process.env.AWS_REGION || 'us-east-1'
});

/**
 * Lambda Response Format
 * {
 *   "text": "Response text",
 *   "thinking": "Reasoning process (optional)",
 *   "tasks": [{ "id": "1", "title": "Task 1", "status": "completed" }],
 *   "tokensInput": 150,
 *   "tokensOutput": 200
 * }
 */

/**
 * Lambda Payload Format
 * {
 *   "messages": [{ "role": "user", "content": "..." }],
 *   "mode": "chat|thinking|tasks",
 *   "enabledSkills": ["code-review"],
 *   "systemPrompt": "You are Zynth...",
 *   "maxTokens": 4096,
 *   "temperature": 0.7
 * }
 */

class LambdaInvoker {
  constructor() {
    this.maxRetries = 3;
    this.retryDelays = [1000, 2000, 4000]; // 1s, 2s, 4s exponential backoff
    this.defaultTimeout = 30000; // 30 seconds
  }

  /**
   * Invoke a Lambda function with retry logic and error handling
   * 
   * @param {string} lambdaArn - ARN of the Lambda function to invoke
   * @param {object} payload - Request payload for Lambda
   * @param {object} options - Configuration options
   * @param {number} options.timeout - Timeout in milliseconds (default: 30000)
   * @param {number} options.retries - Number of retries (default: 3)
   * @returns {Promise<object>} Lambda response
   * @throws {Error} If all retries fail
   */
  async invokeLambda(lambdaArn, payload, options = {}) {
    const timeout = options.timeout || this.defaultTimeout;
    const maxRetries = options.retries !== undefined ? options.retries : this.maxRetries;
    
    let lastError;
    
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        logger.info(`[Lambda] Invoking ${lambdaArn} (attempt ${attempt + 1}/${maxRetries + 1})`, {
          lambdaArn,
          attempt: attempt + 1,
          maxRetries: maxRetries + 1,
          payloadSize: JSON.stringify(payload).length
        });

        const response = await this._invokeWithTimeout(lambdaArn, payload, timeout);
        
        logger.info(`[Lambda] Invocation successful for ${lambdaArn}`, {
          lambdaArn,
          attempt: attempt + 1,
          responseSize: JSON.stringify(response).length
        });

        return response;
      } catch (error) {
        lastError = error;
        
        logger.warn(`[Lambda] Invocation failed for ${lambdaArn} (attempt ${attempt + 1}/${maxRetries + 1})`, {
          lambdaArn,
          attempt: attempt + 1,
          error: error.message,
          code: error.code,
          statusCode: error.statusCode
        });

        // Don't retry on certain errors
        if (this._isNonRetryableError(error)) {
          logger.error(`[Lambda] Non-retryable error for ${lambdaArn}`, {
            lambdaArn,
            error: error.message,
            code: error.code
          });
          throw error;
        }

        // If this was the last attempt, throw the error
        if (attempt === maxRetries) {
          logger.error(`[Lambda] All retries exhausted for ${lambdaArn}`, {
            lambdaArn,
            totalAttempts: maxRetries + 1,
            error: error.message
          });
          throw error;
        }

        // Wait before retrying with exponential backoff
        const delayMs = this.retryDelays[attempt];
        logger.info(`[Lambda] Waiting ${delayMs}ms before retry`, {
          lambdaArn,
          delayMs,
          nextAttempt: attempt + 2
        });
        
        await this._sleep(delayMs);
      }
    }

    // Should not reach here, but just in case
    throw lastError || new Error('Lambda invocation failed');
  }

  /**
   * Invoke Lambda with timeout protection
   * 
   * @private
   * @param {string} lambdaArn - ARN of the Lambda function
   * @param {object} payload - Request payload
   * @param {number} timeout - Timeout in milliseconds
   * @returns {Promise<object>} Lambda response
   */
  async _invokeWithTimeout(lambdaArn, payload, timeout) {
    return Promise.race([
      this._invokeAsync(lambdaArn, payload),
      this._timeoutPromise(timeout)
    ]);
  }

  /**
   * Invoke Lambda asynchronously
   * 
   * @private
   * @param {string} lambdaArn - ARN of the Lambda function
   * @param {object} payload - Request payload
   * @returns {Promise<object>} Lambda response
   */
  async _invokeAsync(lambdaArn, payload) {
    const command = new InvokeCommand({
      FunctionName: lambdaArn,
      InvocationType: 'RequestResponse',
      Payload: JSON.stringify(payload)
    });

    try {
      const data = await lambda.send(command);

      // Parse the response
      const responsePayload = JSON.parse(
        typeof data.Payload === 'string' ? data.Payload : new TextDecoder().decode(data.Payload)
      );

      // Check for Lambda function errors
      if (data.FunctionError) {
        const error = new Error(`Lambda function error: ${responsePayload.errorMessage || 'Unknown error'}`);
        error.code = 'LAMBDA_FUNCTION_ERROR';
        error.statusCode = 500;
        error.lambdaError = responsePayload;
        throw error;
      }

      // Validate response format
      if (!responsePayload.text && !responsePayload.error) {
        const error = new Error('Invalid Lambda response format: missing text or error field');
        error.code = 'INVALID_RESPONSE_FORMAT';
        error.statusCode = 500;
        throw error;
      }

      return responsePayload;
    } catch (error) {
      if (error.code === 'LAMBDA_FUNCTION_ERROR' || error.code === 'INVALID_RESPONSE_FORMAT') {
        throw error;
      }

      const wrappedError = new Error(`Failed to invoke Lambda: ${error.message}`);
      wrappedError.code = error.code || 'LAMBDA_INVOKE_ERROR';
      wrappedError.statusCode = error.$metadata?.httpStatusCode || 500;
      throw wrappedError;
    }
  }

  /**
   * Create a timeout promise
   * 
   * @private
   * @param {number} ms - Timeout in milliseconds
   * @returns {Promise<never>} Rejects after timeout
   */
  _timeoutPromise(ms) {
    return new Promise((_, reject) => {
      setTimeout(() => {
        const error = new Error(`Lambda invocation timed out after ${ms}ms`);
        error.code = 'LAMBDA_TIMEOUT';
        error.statusCode = 504;
        reject(error);
      }, ms);
    });
  }

  /**
   * Check if error is non-retryable
   * 
   * @private
   * @param {Error} error - Error to check
   * @returns {boolean} True if error should not be retried
   */
  _isNonRetryableError(error) {
    const nonRetryableCodes = [
      'InvalidParameterException',
      'ResourceNotFoundException',
      'InvalidRequestException',
      'AccessDeniedException',
      'UnauthorizedOperation',
      'ValidationException'
    ];

    return nonRetryableCodes.includes(error.code);
  }

  /**
   * Sleep for specified milliseconds
   * 
   * @private
   * @param {number} ms - Milliseconds to sleep
   * @returns {Promise<void>}
   */
  _sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  /**
   * Get Lambda function health status
   * 
   * @param {string} lambdaArn - ARN of the Lambda function
   * @returns {Promise<object>} Health status
   */
  async getHealth(lambdaArn) {
    try {
      logger.info(`[Lambda] Checking health for ${lambdaArn}`);

      const testPayload = {
        messages: [{ role: 'user', content: 'ping' }],
        mode: 'chat',
        enabledSkills: [],
        systemPrompt: 'Respond with "pong"',
        maxTokens: 10,
        temperature: 0.7
      };

      const response = await this._invokeWithTimeout(lambdaArn, testPayload, 5000);

      logger.info(`[Lambda] Health check passed for ${lambdaArn}`);

      return {
        available: true,
        lambdaArn,
        timestamp: new Date().toISOString()
      };
    } catch (error) {
      logger.warn(`[Lambda] Health check failed for ${lambdaArn}`, {
        lambdaArn,
        error: error.message
      });

      return {
        available: false,
        lambdaArn,
        error: error.message,
        timestamp: new Date().toISOString()
      };
    }
  }
}

// Export singleton instance
module.exports = new LambdaInvoker();
