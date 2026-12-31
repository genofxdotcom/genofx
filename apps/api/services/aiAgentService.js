/**
 * AI Agent Service
 * 
 * Uses Amazon Bedrock Titan Text Lite (us-east-1) for:
 * - Chat responses from docs context (≤1500 chars)
 * - Email draft generation from one-liners (≤2000 chars)
 * - Bulk draft replies (up to 50, skip failures)
 * - Daily summary generation
 * 
 * READ-ONLY: Never writes to DB, sends emails, or executes commands.
 * All calls wrapped in try/catch with graceful fallback.
 */

const { BedrockRuntimeClient, InvokeModelCommand } = require('@aws-sdk/client-bedrock-runtime');
const { log } = require('../utils/logger');

const MODEL_ID = 'amazon.titan-text-lite-v1';
const REGION = 'us-east-1';
const MAX_TOKENS = 4096;
const TIMEOUT_MS = 15000;

const CHAT_RESPONSE_LIMIT = 1500;
const DRAFT_REPLY_LIMIT = 2000;
const BULK_MAX = 50;

const FALLBACK_MESSAGE = "I'm temporarily unavailable. Please try again later.";

class AIAgentService {
  constructor() {
    this.client = new BedrockRuntimeClient({
      region: REGION,
      requestHandler: { requestTimeout: TIMEOUT_MS },
    });
  }

  /**
   * Generate chat response from user query using docs context
   * @param {string} userQuery - User's question (any length)
   * @param {string} docsContext - Relevant documentation sections
   * @returns {string} Response ≤1500 chars
   */
  async chatResponse(userQuery, docsContext = '') {
    try {
      const prompt = this._buildChatPrompt(userQuery, docsContext);
      const response = await this._invoke(prompt);
      return response.slice(0, CHAT_RESPONSE_LIMIT);
    } catch (error) {
      log.error('AI chatResponse failed', { error: error.message, query: userQuery?.slice(0, 100) });
      return FALLBACK_MESSAGE;
    }
  }

  /**
   * Generate email draft from a one-liner
   * @param {string} oneLiner - Brief reply instruction (≤280 chars)
   * @param {object} originalEmail - { from, subject, body }
   * @returns {string} Full email draft ≤2000 chars
   */
  async draftEmailReply(oneLiner, originalEmail = {}) {
    try {
      const prompt = this._buildDraftPrompt(oneLiner, originalEmail);
      const response = await this._invoke(prompt);
      return response.slice(0, DRAFT_REPLY_LIMIT);
    } catch (error) {
      log.error('AI draftEmailReply failed', { error: error.message, oneLiner: oneLiner?.slice(0, 100) });
      throw error; // Propagate for bulk handling
    }
  }

  /**
   * Bulk draft replies — processes up to 50 messages, skips failures
   * @param {Array} messages - [{ id, quick_reply, from_address, subject, body_text }]
   * @returns {{ results: Array, failures: Array }}
   */
  async bulkDraftReplies(messages = []) {
    const results = [];
    const failures = [];

    const batch = messages.slice(0, BULK_MAX);

    for (const msg of batch) {
      try {
        const draft = await this.draftEmailReply(msg.quick_reply, {
          from: msg.from_address,
          subject: msg.subject,
          body: msg.body_text,
        });
        results.push({ id: msg.id, draft });
      } catch (err) {
        failures.push({ id: msg.id, error: err.message });
      }
    }

    return { results, failures };
  }

  /**
   * Generate daily summary of inbox and chat activity
   * @param {Array} inboxMessages - Today's inbox messages
   * @param {Array} chatMessages - Today's chat messages
   * @returns {string} Summary text
   */
  async generateDailySummary(inboxMessages = [], chatMessages = []) {
    try {
      const prompt = this._buildSummaryPrompt(inboxMessages, chatMessages);
      const response = await this._invoke(prompt);
      return response;
    } catch (error) {
      log.error('AI generateDailySummary failed', { error: error.message });
      return 'Daily summary generation failed. Please check logs.';
    }
  }

  // ============================================================================
  // PROMPT BUILDERS
  // ============================================================================

  _buildChatPrompt(userQuery, docsContext) {
    return [
      'You are GenofX Support AI, a helpful assistant for the GenofX Cloud OS platform.',
      'Answer questions based on the documentation provided below.',
      'Be concise, accurate, and helpful. If you do not know the answer, say so.',
      'Keep your response under 1500 characters.',
      '',
      '--- DOCUMENTATION ---',
      docsContext || '(No specific documentation available for this query)',
      '',
      '--- USER QUESTION ---',
      userQuery,
      '',
      '--- RESPONSE ---',
    ].join('\n');
  }

  _buildDraftPrompt(oneLiner, originalEmail) {
    const from = originalEmail.from || 'Unknown sender';
    const subject = originalEmail.subject || 'No subject';
    const body = (originalEmail.body || '').slice(0, 500); // Limit context size

    return [
      'Write a professional email reply. Keep it under 2000 characters.',
      'Include a greeting, body that addresses the points, and a professional sign-off.',
      'Sign off as "GenofX Support Team".',
      '',
      `Original email from: ${from}`,
      `Subject: ${subject}`,
      `Body: ${body}`,
      '',
      `Respond based on this instruction: ${oneLiner}`,
      '',
      '--- DRAFT REPLY ---',
    ].join('\n');
  }

  _buildSummaryPrompt(inboxMessages, chatMessages) {
    const inboxCount = inboxMessages.length;
    const chatCount = chatMessages.length;

    // Build brief overview of messages for context
    const inboxSummary = inboxMessages.slice(0, 20).map(m =>
      `- From: ${m.from_address || 'unknown'}, Subject: ${(m.subject || 'No subject').slice(0, 60)}`
    ).join('\n');

    const chatSummary = chatMessages.slice(0, 20).map(m =>
      `- ${m.sender_type || 'user'}: ${(m.content || '').slice(0, 80)}`
    ).join('\n');

    return [
      'Summarize today\'s support activity for the GenofX platform admin team.',
      'Be concise and highlight key themes, urgent issues, and notable patterns.',
      '',
      `Total inbox messages: ${inboxCount}`,
      `Total chat messages: ${chatCount}`,
      '',
      '--- INBOX ACTIVITY ---',
      inboxSummary || '(No inbox messages today)',
      '',
      '--- CHAT ACTIVITY ---',
      chatSummary || '(No chat messages today)',
      '',
      '--- DAILY SUMMARY ---',
    ].join('\n');
  }

  // ============================================================================
  // BEDROCK INVOCATION
  // ============================================================================

  /**
   * Invoke Bedrock Titan Text Lite
   * @param {string} prompt - Full prompt text
   * @returns {string} Model response text
   */
  async _invoke(prompt) {
    const payload = {
      inputText: prompt,
      textGenerationConfig: {
        maxTokenCount: MAX_TOKENS,
        temperature: 0.3,
        topP: 0.9,
      },
    };

    const command = new InvokeModelCommand({
      modelId: MODEL_ID,
      contentType: 'application/json',
      accept: 'application/json',
      body: JSON.stringify(payload),
    });

    const response = await this.client.send(command);
    const result = JSON.parse(new TextDecoder().decode(response.body));
    return (result.results?.[0]?.outputText || '').trim();
  }
}

module.exports = new AIAgentService();
