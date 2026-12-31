/**
 * LiteLLM Integration Service
 * 
 * Manages integration with LiteLLM to support 50+ LLM providers
 * Handles model discovery, validation, and provider-specific configurations
 */

const axios = require('axios');
const { query } = require('../config/db');
const encryptionService = require('./encryptionService');

// LiteLLM API endpoint
const LITELLM_API_URL = process.env.LITELLM_API_URL || 'http://localhost:4000';

// Supported providers with their configurations
const SUPPORTED_PROVIDERS = {
  openai: {
    name: 'OpenAI',
    models: ['gpt-4', 'gpt-4-turbo', 'gpt-3.5-turbo'],
    keyFormat: 'sk-*',
    supportsTools: true,
  },
  anthropic: {
    name: 'Anthropic',
    models: ['claude-3-opus', 'claude-3-sonnet', 'claude-3-haiku'],
    keyFormat: 'sk-ant-*',
    supportsTools: true,
  },
  google: {
    name: 'Google Gemini',
    models: ['gemini-pro', 'gemini-pro-vision'],
    keyFormat: 'AIza*',
    supportsTools: true,
  },
  groq: {
    name: 'Groq',
    models: ['mixtral-8x7b-32768', 'llama2-70b-4096'],
    keyFormat: 'gsk_*',
    supportsTools: false,
  },
  mistral: {
    name: 'Mistral AI',
    models: ['mistral-large', 'mistral-medium', 'mistral-small'],
    keyFormat: 'sk-*',
    supportsTools: true,
  },
  deepseek: {
    name: 'DeepSeek',
    models: ['deepseek-chat', 'deepseek-coder'],
    keyFormat: 'sk-*',
    supportsTools: true,
  },
  kimi: {
    name: 'Kimi (Moonshot)',
    models: ['moonshot-v1-8k', 'moonshot-v1-32k', 'moonshot-v1-128k'],
    keyFormat: 'sk-*',
    supportsTools: true,
  },
  qwen: {
    name: 'Alibaba Qwen',
    models: ['qwen-max', 'qwen-plus', 'qwen-turbo'],
    keyFormat: 'sk-*',
    supportsTools: true,
  },
  glm: {
    name: 'Zhipu GLM',
    models: ['glm-4', 'glm-3-turbo'],
    keyFormat: '*',
    supportsTools: true,
  },
  ernie: {
    name: 'Baidu ERNIE',
    models: ['ernie-4.0', 'ernie-3.5-turbo'],
    keyFormat: '*',
    supportsTools: true,
  },
  cohere: {
    name: 'Cohere',
    models: ['command', 'command-light'],
    keyFormat: '*',
    supportsTools: false,
  },
  replicate: {
    name: 'Replicate',
    models: ['llama-2-70b', 'mistral-7b'],
    keyFormat: '*',
    supportsTools: false,
  },
  huggingface: {
    name: 'Hugging Face',
    models: ['meta-llama/Llama-2-70b-hf'],
    keyFormat: 'hf_*',
    supportsTools: false,
  },
  together: {
    name: 'Together AI',
    models: ['togethercomputer/llama-2-70b-chat'],
    keyFormat: '*',
    supportsTools: false,
  },
  aleph_alpha: {
    name: 'Aleph Alpha',
    models: ['luminous-supreme', 'luminous-extended'],
    keyFormat: '*',
    supportsTools: false,
  },
  baseten: {
    name: 'Baseten',
    models: ['*'],
    keyFormat: '*',
    supportsTools: false,
  },
  nlp_cloud: {
    name: 'NLP Cloud',
    models: ['gpt-j', 'gpt-neox-20b'],
    keyFormat: '*',
    supportsTools: false,
  },
  petals: {
    name: 'Petals',
    models: ['bigscience/bloom'],
    keyFormat: '*',
    supportsTools: false,
  },
  palm: {
    name: 'Google PaLM',
    models: ['palm-2'],
    keyFormat: '*',
    supportsTools: false,
  },
  bedrock: {
    name: 'AWS Bedrock',
    models: ['anthropic.claude-v2', 'meta.llama2-70b-chat-v1'],
    keyFormat: 'aws_*',
    supportsTools: true,
  },
  azure: {
    name: 'Azure OpenAI',
    models: ['gpt-4', 'gpt-35-turbo'],
    keyFormat: '*',
    supportsTools: true,
  },
  vertex_ai: {
    name: 'Google Vertex AI',
    models: ['text-bison', 'code-bison'],
    keyFormat: '*',
    supportsTools: false,
  },
  ai21: {
    name: 'AI21 Labs',
    models: ['j2-mid', 'j2-ultra'],
    keyFormat: '*',
    supportsTools: false,
  },
  aliyun: {
    name: 'Aliyun Dashscope',
    models: ['qwen-v1'],
    keyFormat: '*',
    supportsTools: false,
  },
  baseten_llama: {
    name: 'Baseten Llama',
    models: ['llama-2-70b'],
    keyFormat: '*',
    supportsTools: false,
  },
};

/**
 * Get list of supported providers
 */
function getSupportedProviders() {
  return Object.entries(SUPPORTED_PROVIDERS).map(([key, config]) => ({
    id: key,
    name: config.name,
    supportsTools: config.supportsTools,
    modelCount: config.models.length,
  }));
}

/**
 * Get provider configuration
 */
function getProviderConfig(provider) {
  return SUPPORTED_PROVIDERS[provider] || null;
}

/**
 * Validate API key format
 */
function validateKeyFormat(provider, apiKey) {
  const config = SUPPORTED_PROVIDERS[provider];
  if (!config) return false;
  
  const pattern = config.keyFormat;
  if (pattern === '*') return true; // Accept any format
  
  // Simple pattern matching
  if (pattern.includes('*')) {
    const regex = new RegExp(`^${pattern.replace(/\*/g, '.*')}$`);
    return regex.test(apiKey);
  }
  
  return apiKey.startsWith(pattern);
}

/**
 * Test API key with provider
 */
async function testApiKey(provider, apiKey) {
  try {
    // For now, we'll do basic validation
    // In production, you'd make a test API call to the provider
    
    if (!validateKeyFormat(provider, apiKey)) {
      return {
        valid: false,
        error: `Invalid API key format for ${provider}`,
      };
    }
    
    // TODO: Make actual test call to provider
    // This would depend on the provider's API
    
    return {
      valid: true,
      message: 'API key format is valid',
    };
  } catch (error) {
    return {
      valid: false,
      error: error.message,
    };
  }
}

/**
 * Fetch available models from LiteLLM
 */
async function fetchModelsFromLiteLLM() {
  try {
    const response = await axios.get(`${LITELLM_API_URL}/models`, {
      timeout: 10000,
    });
    
    return response.data.models || [];
  } catch (error) {
    console.error('[LiteLLM] Error fetching models:', error.message);
    // Return default models if LiteLLM is unavailable
    return getDefaultModels();
  }
}

/**
 * Get default models for each provider
 */
function getDefaultModels() {
  const models = [];
  
  Object.entries(SUPPORTED_PROVIDERS).forEach(([provider, config]) => {
    config.models.forEach(modelName => {
      if (modelName !== '*') {
        models.push({
          provider,
          name: modelName,
          displayName: `${config.name} - ${modelName}`,
          supportsTools: config.supportsTools,
          maxTokens: 4096, // Default
        });
      }
    });
  });
  
  return models;
}

/**
 * Sync models from LiteLLM to database
 */
async function syncModelsToDatabase(workspaceId = null) {
  try {
    console.log('[LiteLLM] Starting model sync...');
    
    const models = await fetchModelsFromLiteLLM();
    let syncedCount = 0;
    
    for (const model of models) {
      try {
        const provider = model.provider || 'unknown';
        const name = model.name || model.id;
        const displayName = model.displayName || name;
        const maxTokens = model.maxTokens || model.context_window || 4096;
        const supportsTools = model.supportsTools !== false;
        
        // If workspaceId is provided, sync for that workspace
        // Otherwise, sync as platform models (workspace_id = NULL)
        const wsId = workspaceId || null;
        
        await query(
          `INSERT INTO ai_models (workspace_id, name, provider, model_type, max_tokens, is_active, is_byok, last_synced, metadata)
           VALUES ($1, $2, $3, $4, $5, true, false, NOW(), $6)
           ON CONFLICT (workspace_id, provider, name) DO UPDATE SET
             max_tokens = EXCLUDED.max_tokens,
             is_active = true,
             last_synced = NOW(),
             metadata = EXCLUDED.metadata`,
          [wsId, name, provider, 'chat', maxTokens, JSON.stringify({ supportsTools })]
        );
        
        syncedCount++;
      } catch (error) {
        console.error(`[LiteLLM] Error syncing model ${model.name}:`, error.message);
      }
    }
    
    console.log(`[LiteLLM] Successfully synced ${syncedCount} models`);
    return { success: true, modelsUpdated: syncedCount };
  } catch (error) {
    console.error('[LiteLLM] Sync failed:', error.message);
    throw error;
  }
}

/**
 * Get available models for workspace
 */
async function getAvailableModels(workspaceId) {
  try {
    const result = await query(
      `SELECT * FROM ai_models 
       WHERE (workspace_id = $1 OR workspace_id IS NULL) AND is_active = true
       ORDER BY provider, name`,
      [workspaceId]
    );
    
    return result.rows;
  } catch (error) {
    console.error('[LiteLLM] Error fetching models:', error.message);
    throw error;
  }
}

/**
 * Get models by provider
 */
async function getModelsByProvider(workspaceId, provider) {
  try {
    const result = await query(
      `SELECT * FROM ai_models 
       WHERE (workspace_id = $1 OR workspace_id IS NULL) 
       AND provider = $2 
       AND is_active = true
       ORDER BY name`,
      [workspaceId, provider]
    );
    
    return result.rows;
  } catch (error) {
    console.error('[LiteLLM] Error fetching models by provider:', error.message);
    throw error;
  }
}

/**
 * Add BYOK model for workspace
 */
async function addBYOKModel(workspaceId, userId, provider, modelName, apiKey) {
  try {
    // Validate provider
    if (!SUPPORTED_PROVIDERS[provider]) {
      throw new Error(`Unsupported provider: ${provider}`);
    }
    
    // Validate API key format
    const validation = await testApiKey(provider, apiKey);
    if (!validation.valid) {
      throw new Error(validation.error);
    }
    
    // Encrypt API key
    const encryptedKey = await encryptionService.encrypt(apiKey);
    
    // Store in user_api_keys table
    const result = await query(
      `INSERT INTO user_api_keys (workspace_id, user_id, provider, key_name, encrypted_key, key_hash, is_active)
       VALUES ($1, $2, $3, $4, $5, $6, true)
       RETURNING id, provider, key_name, is_active, created_at`,
      [
        workspaceId,
        userId,
        provider,
        `${provider}-key-${Date.now()}`,
        encryptedKey,
        require('crypto').createHash('sha256').update(apiKey).digest('hex'),
      ]
    );
    
    // Add model to ai_models table
    const modelResult = await query(
      `INSERT INTO ai_models (workspace_id, name, provider, model_type, is_active, is_byok, metadata)
       VALUES ($1, $2, $3, $4, true, true, $5)
       ON CONFLICT (workspace_id, provider, name) DO UPDATE SET
         is_byok = true,
         is_active = true
       RETURNING id, name, provider, is_byok`,
      [
        workspaceId,
        modelName,
        provider,
        'chat',
        JSON.stringify({ userAdded: true, userId }),
      ]
    );
    
    return {
      keyId: result.rows[0].id,
      model: modelResult.rows[0],
    };
  } catch (error) {
    console.error('[LiteLLM] Error adding BYOK model:', error.message);
    throw error;
  }
}

/**
 * Get user's API keys
 */
async function getUserApiKeys(workspaceId, userId) {
  try {
    const result = await query(
      `SELECT id, provider, key_name, is_active, last_used, created_at
       FROM user_api_keys
       WHERE workspace_id = $1 AND user_id = $2
       ORDER BY created_at DESC`,
      [workspaceId, userId]
    );
    
    return result.rows;
  } catch (error) {
    console.error('[LiteLLM] Error fetching user API keys:', error.message);
    throw error;
  }
}

/**
 * Delete user API key
 */
async function deleteUserApiKey(workspaceId, userId, keyId) {
  try {
    // Get the key to find provider
    const keyResult = await query(
      `SELECT provider FROM user_api_keys WHERE id = $1 AND workspace_id = $2 AND user_id = $3`,
      [keyId, workspaceId, userId]
    );
    
    if (keyResult.rows.length === 0) {
      throw new Error('API key not found');
    }
    
    const provider = keyResult.rows[0].provider;
    
    // Delete the key
    await query(
      `DELETE FROM user_api_keys WHERE id = $1 AND workspace_id = $2 AND user_id = $3`,
      [keyId, workspaceId, userId]
    );
    
    // Check if there are any other keys for this provider
    const otherKeys = await query(
      `SELECT COUNT(*) as count FROM user_api_keys 
       WHERE workspace_id = $1 AND user_id = $2 AND provider = $3`,
      [workspaceId, userId, provider]
    );
    
    // If no other keys, deactivate BYOK models for this provider
    if (otherKeys.rows[0].count === 0) {
      await query(
        `UPDATE ai_models SET is_active = false 
         WHERE workspace_id = $1 AND provider = $2 AND is_byok = true`,
        [workspaceId, provider]
      );
    }
    
    return { success: true };
  } catch (error) {
    console.error('[LiteLLM] Error deleting API key:', error.message);
    throw error;
  }
}

/**
 * Get decrypted API key (for use in model calls)
 */
async function getDecryptedApiKey(workspaceId, userId, keyId) {
  try {
    const result = await query(
      `SELECT encrypted_key FROM user_api_keys 
       WHERE id = $1 AND workspace_id = $2 AND user_id = $3`,
      [keyId, workspaceId, userId]
    );
    
    if (result.rows.length === 0) {
      throw new Error('API key not found');
    }
    
    const encryptedKey = result.rows[0].encrypted_key;
    const decryptedKey = await encryptionService.decrypt(encryptedKey);
    
    // Update last_used timestamp
    await query(
      `UPDATE user_api_keys SET last_used = NOW() WHERE id = $1`,
      [keyId]
    );
    
    return decryptedKey;
  } catch (error) {
    console.error('[LiteLLM] Error decrypting API key:', error.message);
    throw error;
  }
}

module.exports = {
  getSupportedProviders,
  getProviderConfig,
  validateKeyFormat,
  testApiKey,
  fetchModelsFromLiteLLM,
  getDefaultModels,
  syncModelsToDatabase,
  getAvailableModels,
  getModelsByProvider,
  addBYOKModel,
  getUserApiKeys,
  deleteUserApiKey,
  getDecryptedApiKey,
};
