/**
 * Model Auto-Update Service
 * 
 * Automatically syncs AI models from providers (AWS Bedrock, OpenAI, etc.)
 * Runs as a background job using Bull queue
 * Updates ai_models table with latest available models
 */

const Queue = require('bull');
const { query } = require('../config/db');
const { BedrockRuntimeClient, ListFoundationModelsCommand } = require('@aws-sdk/client-bedrock-runtime');

// Create queue for model updates
const modelUpdateQueue = new Queue('modelUpdates', process.env.REDIS_URL || 'redis://localhost:6379');

// AWS Bedrock client
const bedrockClient = new BedrockRuntimeClient({ region: process.env.AWS_REGION || 'us-east-1' });

/**
 * Fetch models from AWS Bedrock
 */
async function fetchBedrockModels() {
  try {
    const command = new ListFoundationModelsCommand({});
    const response = await bedrockClient.send(command);
    
    const models = response.modelSummaries || [];
    return models.map(m => ({
      provider: 'bedrock',
      model_id: m.modelId,
      display_name: m.modelName || m.modelId,
      context_window: m.inputTokenLimit || 4096,
      supports_tools: true,
    }));
  } catch (error) {
    console.error('[ModelAutoUpdate] Error fetching Bedrock models:', error.message);
    return [];
  }
}

/**
 * Fetch models from OpenAI API
 */
async function fetchOpenAIModels(apiKey) {
  if (!apiKey) return [];
  
  try {
    const response = await fetch('https://api.openai.com/v1/models', {
      headers: { Authorization: `Bearer ${apiKey}` },
    });
    
    if (!response.ok) {
      console.error('[ModelAutoUpdate] OpenAI API error:', response.status);
      return [];
    }
    
    const data = await response.json();
    const models = data.data || [];
    
    // Filter for chat models
    return models
      .filter(m => m.id.includes('gpt'))
      .map(m => ({
        provider: 'openai',
        model_id: m.id,
        display_name: m.id,
        context_window: 4096,
        supports_tools: true,
      }));
  } catch (error) {
    console.error('[ModelAutoUpdate] Error fetching OpenAI models:', error.message);
    return [];
  }
}

/**
 * Fetch models from Anthropic API
 */
async function fetchAnthropicModels(apiKey) {
  if (!apiKey) return [];
  
  try {
    const response = await fetch('https://api.anthropic.com/v1/models', {
      headers: { 'x-api-key': apiKey },
    });
    
    if (!response.ok) {
      console.error('[ModelAutoUpdate] Anthropic API error:', response.status);
      return [];
    }
    
    const data = await response.json();
    const models = data.data || [];
    
    return models.map(m => ({
      provider: 'anthropic',
      model_id: m.id,
      display_name: m.display_name || m.id,
      context_window: m.input_tokens || 4096,
      supports_tools: true,
    }));
  } catch (error) {
    console.error('[ModelAutoUpdate] Error fetching Anthropic models:', error.message);
    return [];
  }
}

/**
 * Sync models from all providers
 */
async function syncAllModels() {
  try {
    console.log('[ModelAutoUpdate] Starting model sync...');
    
    const allModels = [];
    
    // Fetch from Bedrock
    const bedrockModels = await fetchBedrockModels();
    allModels.push(...bedrockModels);
    console.log(`[ModelAutoUpdate] Fetched ${bedrockModels.length} Bedrock models`);
    
    // Fetch from OpenAI (if key available)
    const openaiKey = process.env.OPENAI_API_KEY;
    if (openaiKey) {
      const openaiModels = await fetchOpenAIModels(openaiKey);
      allModels.push(...openaiModels);
      console.log(`[ModelAutoUpdate] Fetched ${openaiModels.length} OpenAI models`);
    }
    
    // Fetch from Anthropic (if key available)
    const anthropicKey = process.env.ANTHROPIC_API_KEY;
    if (anthropicKey) {
      const anthropicModels = await fetchAnthropicModels(anthropicKey);
      allModels.push(...anthropicModels);
      console.log(`[ModelAutoUpdate] Fetched ${anthropicModels.length} Anthropic models`);
    }
    
    // Upsert models into database
    let upsertCount = 0;
    for (const model of allModels) {
      try {
        await query(
          `INSERT INTO ai_models (provider, model_id, display_name, context_window, supports_tools, is_active, last_synced)
           VALUES ($1, $2, $3, $4, $5, true, NOW())
           ON CONFLICT (provider, model_id) DO UPDATE SET
             display_name = EXCLUDED.display_name,
             context_window = EXCLUDED.context_window,
             supports_tools = EXCLUDED.supports_tools,
             is_active = true,
             last_synced = NOW()`,
          [model.provider, model.model_id, model.display_name, model.context_window, model.supports_tools]
        );
        upsertCount++;
      } catch (error) {
        console.error(`[ModelAutoUpdate] Error upserting model ${model.model_id}:`, error.message);
      }
    }
    
    console.log(`[ModelAutoUpdate] Successfully synced ${upsertCount} models`);
    return { success: true, modelsUpdated: upsertCount };
  } catch (error) {
    console.error('[ModelAutoUpdate] Sync failed:', error.message);
    throw error;
  }
}

/**
 * Process model update job
 */
modelUpdateQueue.process(async (job) => {
  console.log('[ModelAutoUpdate] Processing job:', job.id);
  const result = await syncAllModels();
  return result;
});

/**
 * Job completion handler
 */
modelUpdateQueue.on('completed', (job, result) => {
  console.log(`[ModelAutoUpdate] Job ${job.id} completed:`, result);
});

/**
 * Job failure handler
 */
modelUpdateQueue.on('failed', (job, error) => {
  console.error(`[ModelAutoUpdate] Job ${job.id} failed:`, error.message);
});

/**
 * Schedule periodic model updates
 * Runs every 6 hours
 */
function schedulePeriodicUpdates() {
  const INTERVAL_MS = 6 * 60 * 60 * 1000; // 6 hours
  
  // Run immediately on startup
  modelUpdateQueue.add({}, { repeat: { every: INTERVAL_MS } });
  
  console.log('[ModelAutoUpdate] Scheduled periodic updates every 6 hours');
}

/**
 * Trigger manual model update
 */
async function triggerManualUpdate() {
  try {
    const job = await modelUpdateQueue.add({}, { priority: 10 });
    console.log('[ModelAutoUpdate] Manual update triggered, job ID:', job.id);
    return job;
  } catch (error) {
    console.error('[ModelAutoUpdate] Failed to trigger manual update:', error.message);
    throw error;
  }
}

/**
 * Get model update status
 */
async function getUpdateStatus() {
  try {
    const counts = await modelUpdateQueue.getJobCounts();
    const lastJob = await modelUpdateQueue.getCompleted(0, 1);
    
    return {
      queue: counts,
      lastUpdate: lastJob[0]?.finishedOn || null,
    };
  } catch (error) {
    console.error('[ModelAutoUpdate] Error getting status:', error.message);
    return { error: error.message };
  }
}

module.exports = {
  modelUpdateQueue,
  syncAllModels,
  schedulePeriodicUpdates,
  triggerManualUpdate,
  getUpdateStatus,
};
