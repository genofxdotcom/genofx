/**
 * Custom Model Service
 * Manages user-provided custom AI models with API keys
 */

const { query } = require('../config/db');
const { log } = require('../utils/logger');
const crypto = require('crypto');

// ── Encryption for API keys ───────────────────────────────────────────────────

const ENCRYPTION_KEY = process.env.AI_KEY_ENCRYPTION_SECRET || process.env.SESSION_SECRET?.slice(0, 32) || 'genofx-ai-key-enc-default-32chr!';

function encrypt(text) {
  const iv = crypto.randomBytes(16);
  const cipher = crypto.createCipheriv('aes-256-cbc', Buffer.from(ENCRYPTION_KEY.slice(0, 32)), iv);
  let encrypted = cipher.update(text, 'utf8', 'hex');
  encrypted += cipher.final('hex');
  return iv.toString('hex') + ':' + encrypted;
}

function decrypt(text) {
  const [ivHex, encrypted] = text.split(':');
  const iv = Buffer.from(ivHex, 'hex');
  const decipher = crypto.createDecipheriv('aes-256-cbc', Buffer.from(ENCRYPTION_KEY.slice(0, 32)), iv);
  let decrypted = decipher.update(encrypted, 'hex', 'utf8');
  decrypted += decipher.final('utf8');
  return decrypted;
}

// ── CRUD Operations ───────────────────────────────────────────────────────────

/**
 * Get all custom models for a workspace
 */
exports.getCustomModels = async (workspaceId) => {
  try {
    const result = await query(
      `SELECT id, workspace_id, model_name, model_provider, api_key_format, is_active, created_at, updated_at
       FROM custom_models
       WHERE workspace_id = $1 AND is_active = true
       ORDER BY created_at DESC`,
      [workspaceId]
    );
    return result.rows;
  } catch (error) {
    log.error('[customModelService] Error fetching custom models:', error);
    throw error;
  }
};

/**
 * Get a single custom model by ID
 */
exports.getCustomModel = async (workspaceId, modelId) => {
  try {
    const result = await query(
      `SELECT id, workspace_id, model_name, model_provider, api_key_format, is_active, created_at, updated_at
       FROM custom_models
       WHERE id = $1 AND workspace_id = $2`,
      [modelId, workspaceId]
    );
    return result.rows[0] || null;
  } catch (error) {
    log.error('[customModelService] Error fetching custom model:', error);
    throw error;
  }
};

/**
 * Create a new custom model
 */
exports.createCustomModel = async (workspaceId, { modelName, modelProvider, apiKey, apiKeyFormat }) => {
  try {
    // Validate inputs
    if (!modelName || !modelProvider || !apiKey) {
      throw new Error('Missing required fields: modelName, modelProvider, apiKey');
    }

    // Encrypt API key
    const encryptedKey = encrypt(apiKey);

    // Insert into database
    const result = await query(
      `INSERT INTO custom_models (workspace_id, model_name, model_provider, api_key_encrypted, api_key_format, is_active)
       VALUES ($1, $2, $3, $4, $5, true)
       RETURNING id, workspace_id, model_name, model_provider, api_key_format, is_active, created_at, updated_at`,
      [workspaceId, modelName, modelProvider, encryptedKey, apiKeyFormat || null]
    );

    log.info('[customModelService] Custom model created', { workspaceId, modelName, modelProvider });
    return result.rows[0];
  } catch (error) {
    log.error('[customModelService] Error creating custom model:', error);
    throw error;
  }
};

/**
 * Update a custom model
 */
exports.updateCustomModel = async (workspaceId, modelId, { modelName, modelProvider, apiKey, apiKeyFormat }) => {
  try {
    // Get existing model
    const existing = await exports.getCustomModel(workspaceId, modelId);
    if (!existing) {
      throw new Error('Custom model not found');
    }

    // Prepare update fields
    const updates = [];
    const values = [];
    let paramCount = 1;

    if (modelName !== undefined) {
      updates.push(`model_name = $${paramCount++}`);
      values.push(modelName);
    }

    if (modelProvider !== undefined) {
      updates.push(`model_provider = $${paramCount++}`);
      values.push(modelProvider);
    }

    if (apiKey !== undefined) {
      const encryptedKey = encrypt(apiKey);
      updates.push(`api_key_encrypted = $${paramCount++}`);
      values.push(encryptedKey);
    }

    if (apiKeyFormat !== undefined) {
      updates.push(`api_key_format = $${paramCount++}`);
      values.push(apiKeyFormat);
    }

    updates.push(`updated_at = NOW()`);

    if (updates.length === 1) {
      // Only updated_at changed
      return existing;
    }

    values.push(modelId, workspaceId);

    const result = await query(
      `UPDATE custom_models
       SET ${updates.join(', ')}
       WHERE id = $${paramCount++} AND workspace_id = $${paramCount++}
       RETURNING id, workspace_id, model_name, model_provider, api_key_format, is_active, created_at, updated_at`,
      values
    );

    log.info('[customModelService] Custom model updated', { workspaceId, modelId });
    return result.rows[0];
  } catch (error) {
    log.error('[customModelService] Error updating custom model:', error);
    throw error;
  }
};

/**
 * Delete a custom model
 */
exports.deleteCustomModel = async (workspaceId, modelId) => {
  try {
    const result = await query(
      `UPDATE custom_models
       SET is_active = false, updated_at = NOW()
       WHERE id = $1 AND workspace_id = $2
       RETURNING id`,
      [modelId, workspaceId]
    );

    if (!result.rows[0]) {
      throw new Error('Custom model not found');
    }

    log.info('[customModelService] Custom model deleted', { workspaceId, modelId });
    return true;
  } catch (error) {
    log.error('[customModelService] Error deleting custom model:', error);
    throw error;
  }
};

/**
 * Get decrypted API key for a custom model
 */
exports.getDecryptedApiKey = async (workspaceId, modelId) => {
  try {
    const result = await query(
      `SELECT api_key_encrypted FROM custom_models WHERE id = $1 AND workspace_id = $2`,
      [modelId, workspaceId]
    );

    if (!result.rows[0]) {
      throw new Error('Custom model not found');
    }

    return decrypt(result.rows[0].api_key_encrypted);
  } catch (error) {
    log.error('[customModelService] Error getting decrypted API key:', error);
    throw error;
  }
};

/**
 * Test connection with custom model
 */
exports.testConnection = async (workspaceId, { modelProvider, apiKey }) => {
  try {
    // Validate inputs
    if (!modelProvider || !apiKey) {
      throw new Error('Missing modelProvider or apiKey');
    }

    // Test based on provider
    switch (modelProvider.toLowerCase()) {
      case 'openai':
        return await testOpenAIConnection(apiKey);
      case 'anthropic':
        return await testAnthropicConnection(apiKey);
      case 'gemini':
        return await testGeminiConnection(apiKey);
      case 'groq':
        return await testGroqConnection(apiKey);
      case 'mistral':
        return await testMistralConnection(apiKey);
      default:
        throw new Error(`Unsupported provider: ${modelProvider}`);
    }
  } catch (error) {
    log.error('[customModelService] Error testing connection:', error);
    throw error;
  }
};

// ── Provider-specific connection tests ─────────────────────────────────────────

async function testOpenAIConnection(apiKey) {
  try {
    const response = await fetch('https://api.openai.com/v1/models', {
      headers: { 'Authorization': `Bearer ${apiKey}` }
    });
    if (!response.ok) {
      throw new Error(`OpenAI API error: ${response.status}`);
    }
    return { success: true, message: 'OpenAI connection successful' };
  } catch (error) {
    throw new Error(`OpenAI connection failed: ${error.message}`);
  }
}

async function testAnthropicConnection(apiKey) {
  try {
    const response = await fetch('https://api.anthropic.com/v1/models', {
      headers: { 'x-api-key': apiKey }
    });
    if (!response.ok) {
      throw new Error(`Anthropic API error: ${response.status}`);
    }
    return { success: true, message: 'Anthropic connection successful' };
  } catch (error) {
    throw new Error(`Anthropic connection failed: ${error.message}`);
  }
}

async function testGeminiConnection(apiKey) {
  try {
    const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${apiKey}`);
    if (!response.ok) {
      throw new Error(`Gemini API error: ${response.status}`);
    }
    return { success: true, message: 'Gemini connection successful' };
  } catch (error) {
    throw new Error(`Gemini connection failed: ${error.message}`);
  }
}

async function testGroqConnection(apiKey) {
  try {
    const response = await fetch('https://api.groq.com/openai/v1/models', {
      headers: { 'Authorization': `Bearer ${apiKey}` }
    });
    if (!response.ok) {
      throw new Error(`Groq API error: ${response.status}`);
    }
    return { success: true, message: 'Groq connection successful' };
  } catch (error) {
    throw new Error(`Groq connection failed: ${error.message}`);
  }
}

async function testMistralConnection(apiKey) {
  try {
    const response = await fetch('https://api.mistral.ai/v1/models', {
      headers: { 'Authorization': `Bearer ${apiKey}` }
    });
    if (!response.ok) {
      throw new Error(`Mistral API error: ${response.status}`);
    }
    return { success: true, message: 'Mistral connection successful' };
  } catch (error) {
    throw new Error(`Mistral connection failed: ${error.message}`);
  }
}
