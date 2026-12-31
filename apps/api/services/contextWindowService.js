/**
 * Context Window Service
 * 
 * Manages context window usage and automatic trimming for AI agent conversations.
 * 
 * Token Counting Algorithm:
 * - System prompt: ~50 tokens
 * - Per message overhead: 4 tokens
 * - Per character in content: 1 token per 4 characters (rounded up)
 * 
 * Example:
 * - System prompt: 50 tokens
 * - Message 1 (role + content): 4 + ceil(content.length / 4) tokens
 * - Message 2 (role + content): 4 + ceil(content.length / 4) tokens
 * - Total: 50 + sum of all message tokens
 */

const { log } = require('../utils/logger');

// Constants
const SYSTEM_PROMPT_TOKENS = 50;
const MESSAGE_OVERHEAD_TOKENS = 4;
const CHARACTERS_PER_TOKEN = 4;
const RESPONSE_RESERVE_TOKENS = 1000;
const MIN_MESSAGES_TO_KEEP = 1;

/**
 * Calculate tokens used by a single message
 * 
 * @param {Object} message - Message object with role and content
 * @returns {number} Token count for the message
 */
function calculateMessageTokens(message) {
  if (!message || !message.content) {
    return MESSAGE_OVERHEAD_TOKENS;
  }

  const contentLength = message.content.length;
  const contentTokens = Math.ceil(contentLength / CHARACTERS_PER_TOKEN);
  
  return MESSAGE_OVERHEAD_TOKENS + contentTokens;
}

/**
 * Calculate total context usage for messages
 * 
 * @param {Array} messages - Array of message objects with role and content
 * @param {number} modelContextWindow - Maximum context window size in tokens
 * @returns {Object} Context usage object with tokensUsed, tokensRemaining, percentageUsed, isExceeded
 */
function calculateContextUsage(messages, modelContextWindow) {
  try {
    // Validate inputs
    if (!Array.isArray(messages)) {
      throw new Error('Messages must be an array');
    }

    if (typeof modelContextWindow !== 'number' || modelContextWindow <= 0) {
      throw new Error('Model context window must be a positive number');
    }

    // Calculate total tokens
    let tokensUsed = SYSTEM_PROMPT_TOKENS;

    for (const message of messages) {
      if (message && typeof message === 'object') {
        tokensUsed += calculateMessageTokens(message);
      }
    }

    const tokensRemaining = Math.max(0, modelContextWindow - tokensUsed);
    const percentageUsed = (tokensUsed / modelContextWindow) * 100;
    const isExceeded = tokensUsed > modelContextWindow;

    return {
      tokensUsed,
      tokensRemaining,
      percentageUsed: Math.round(percentageUsed * 100) / 100, // Round to 2 decimal places
      isExceeded,
    };
  } catch (error) {
    log.error('Error calculating context usage', { error: error.message });
    throw new Error(`Failed to calculate context usage: ${error.message}`);
  }
}

/**
 * Trim messages to fit within context window
 * 
 * Removes oldest messages first while preserving:
 * - System prompt (always kept)
 * - At least 1 message
 * - Most recent messages for conversation continuity
 * 
 * @param {Array} messages - Array of message objects
 * @param {number} modelContextWindow - Maximum context window size in tokens
 * @param {string} systemPrompt - System prompt text (optional)
 * @returns {Array} Trimmed messages array
 */
function trimContextWindow(messages, modelContextWindow, systemPrompt) {
  try {
    // Validate inputs
    if (!Array.isArray(messages)) {
      throw new Error('Messages must be an array');
    }

    if (typeof modelContextWindow !== 'number' || modelContextWindow <= 0) {
      throw new Error('Model context window must be a positive number');
    }

    // If no messages, return empty array
    if (messages.length === 0) {
      return [];
    }

    // Calculate reserved tokens
    const systemPromptTokens = systemPrompt 
      ? SYSTEM_PROMPT_TOKENS + Math.ceil(systemPrompt.length / CHARACTERS_PER_TOKEN)
      : SYSTEM_PROMPT_TOKENS;
    
    const reservedTokens = systemPromptTokens + RESPONSE_RESERVE_TOKENS;
    const availableTokens = modelContextWindow - reservedTokens;

    // If available tokens is negative or very small, keep only the most recent message
    if (availableTokens <= 0) {
      return messages.slice(-1);
    }

    // Calculate tokens for each message
    const messagesWithTokens = messages.map((msg, index) => ({
      index,
      message: msg,
      tokens: calculateMessageTokens(msg),
    }));

    // Start with the most recent message (always keep at least 1)
    let trimmedMessages = [messagesWithTokens[messagesWithTokens.length - 1].message];
    let currentTokens = messagesWithTokens[messagesWithTokens.length - 1].tokens;

    // Add messages from most recent to oldest, stopping when we exceed available tokens
    for (let i = messagesWithTokens.length - 2; i >= 0; i--) {
      const messageTokens = messagesWithTokens[i].tokens;
      
      if (currentTokens + messageTokens <= availableTokens) {
        trimmedMessages.unshift(messagesWithTokens[i].message);
        currentTokens += messageTokens;
      } else {
        // Stop adding messages when we would exceed available tokens
        break;
      }
    }

    return trimmedMessages;
  } catch (error) {
    log.error('Error trimming context window', { error: error.message });
    throw new Error(`Failed to trim context window: ${error.message}`);
  }
}

/**
 * Check if context window is exceeded
 * 
 * @param {Array} messages - Array of message objects
 * @param {number} modelContextWindow - Maximum context window size in tokens
 * @returns {boolean} True if context window is exceeded
 */
function isContextWindowExceeded(messages, modelContextWindow) {
  try {
    // Validate inputs
    if (!Array.isArray(messages)) {
      throw new Error('Messages must be an array');
    }

    if (typeof modelContextWindow !== 'number' || modelContextWindow <= 0) {
      throw new Error('Model context window must be a positive number');
    }

    const usage = calculateContextUsage(messages, modelContextWindow);
    return usage.isExceeded;
  } catch (error) {
    log.error('Error checking context window exceeded', { error: error.message });
    throw new Error(`Failed to check context window exceeded: ${error.message}`);
  }
}

module.exports = {
  calculateContextUsage,
  trimContextWindow,
  isContextWindowExceeded,
  // Export constants for testing
  SYSTEM_PROMPT_TOKENS,
  MESSAGE_OVERHEAD_TOKENS,
  CHARACTERS_PER_TOKEN,
  RESPONSE_RESERVE_TOKENS,
};
