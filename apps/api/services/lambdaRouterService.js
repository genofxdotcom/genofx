/**
 * Lambda Router Service
 * 
 * Routes AI requests to appropriate Lambda functions based on model selection.
 * Handles credit deduction, free limit enforcement, and usage tracking.
 * 
 * Models:
 * - GPT-4: 0.09 credits/request, 1000 free/month
 * - Claude: 1.3 credits/request, 500 free/month
 * - Llama: 0.7 credits/request, 2000 free/month
 */

const { query } = require('../config/db');
const { log } = require('../utils/logger');
const lambdaInvoker = require('./lambdaInvoker');
const aiModelCreditService = require('./aiModelCreditService');

// ── Model configuration ───────────────────────────────────────────────────────

const MODEL_CONFIG = {
  'gpt-4': {
    name: 'GPT-4',
    creditRate: parseFloat(process.env.CREDIT_RATE_GPT4 || '0.09'),
    freeLimit: parseInt(process.env.FREE_LIMIT_GPT4 || '1000'),
    lambdaArn: process.env.LAMBDA_GPT4_ARN,
    lambdaFunction: process.env.LAMBDA_FUNCTION_GPT4 || 'genofx-ai-gpt-4',
  },
  'claude': {
    name: 'Claude',
    creditRate: parseFloat(process.env.CREDIT_RATE_CLAUDE || '1.3'),
    freeLimit: parseInt(process.env.FREE_LIMIT_CLAUDE || '500'),
    lambdaArn: process.env.LAMBDA_CLAUDE_ARN,
    lambdaFunction: process.env.LAMBDA_FUNCTION_CLAUDE || 'genofx-ai-claude',
  },
  'llama': {
    name: 'Llama',
    creditRate: parseFloat(process.env.CREDIT_RATE_LLAMA || '0.7'),
    freeLimit: parseInt(process.env.FREE_LIMIT_LLAMA || '2000'),
    lambdaArn: process.env.LAMBDA_LLAMA_ARN,
    lambdaFunction: process.env.LAMBDA_FUNCTION_LLAMA || 'genofx-ai-llama',
  },
};

// ── Get available tiers ───────────────────────────────────────────────────────

async function getAvailableTiers(userId, workspaceId) {
  const tiers = [];
  
  for (const [modelId, config] of Object.entries(MODEL_CONFIG)) {
    const usage = await aiModelCreditService.getModelUsage(userId, workspaceId, modelId);
    
    tiers.push({
      id: modelId,
      name: config.name,
      contextWindow: 8192, // Default context window
      costCredits: config.creditRate,
      freeLimit: config.freeLimit,
      requestsUsed: usage.requestsUsed,
      requestsRemaining: usage.requestsRemaining,
      available: true,
    });
  }
  
  return tiers;
}

// ── Select model tier ─────────────────────────────────────────────────────────

async function selectModelTier(userId, workspaceId, preferredModel = 'gpt-4') {
  try {
    const config = MODEL_CONFIG[preferredModel];
    if (!config) {
      return {
        success: false,
        error: 'Invalid model',
        message: `Model ${preferredModel} not found`,
      };
    }

    // Check if user can use this model
    const userCredits = await getUserCredits(userId, workspaceId);
    const canUse = await aiModelCreditService.canUseModel(
      userId,
      workspaceId,
      preferredModel,
      userCredits
    );

    if (!canUse.canUse) {
      return {
        success: false,
        error: 'Insufficient credits',
        message: `Not enough credits for ${config.name}. Need ${canUse.creditsNeeded}, have ${canUse.creditsAvailable}`,
        suggestedTier: 'gpt-4', // Fallback to cheapest model
      };
    }

    return {
      success: true,
      model: preferredModel,
      name: config.name,
      contextWindow: 8192,
      creditRate: config.creditRate,
      freeLimit: config.freeLimit,
    };
  } catch (error) {
    log.error('Error selecting model tier', { userId, workspaceId, preferredModel, error: error.message });
    return {
      success: false,
      error: 'Failed to select model',
      message: error.message,
    };
  }
}

// ── Invoke Lambda with fallback ───────────────────────────────────────────────

async function invokeWithFallback(userId, workspaceId, messages, mode, enabledSkills, preferredModel = 'gpt-4') {
  const startTime = Date.now();
  
  try {
    // Select model tier
    const tierSelection = await selectModelTier(userId, workspaceId, preferredModel);
    if (!tierSelection.success) {
      return {
        success: false,
        error: tierSelection.error,
        message: tierSelection.message,
      };
    }

    const modelId = tierSelection.model;
    const config = MODEL_CONFIG[modelId];
    const lambdaFunction = config.lambdaArn || config.lambdaFunction;

    log.info('[lambdaRouter] Invoking Lambda', {
      userId,
      workspaceId,
      model: modelId,
      lambdaFunction,
      messageCount: messages.length,
    });

    // Invoke Lambda
    const lambdaResult = await lambdaInvoker.invokeLambda(lambdaFunction, {
      messages,
      mode,
      enabledSkills,
      systemPrompt: buildSystemPrompt(mode, enabledSkills),
    });

    const responseTime = Date.now() - startTime;

    // Check if within free limit
    const usage = await aiModelCreditService.getModelUsage(userId, workspaceId, modelId);
    const isWithinFreeLimit = usage.isWithinFreeLimit;
    const creditsUsed = isWithinFreeLimit ? 0 : config.creditRate;

    // Log usage
    await aiModelCreditService.logUsage(userId, workspaceId, modelId, {
      tokensInput: lambdaResult.tokensInput || 0,
      tokensOutput: lambdaResult.tokensOutput || 0,
      mode,
      enabledSkills,
      lambdaInvocationTimeMs: responseTime,
      responseTimeMs: responseTime,
      success: true,
    });

    // Deduct credits if not within free limit
    if (!isWithinFreeLimit && creditsUsed > 0) {
      await deductCredits(userId, workspaceId, creditsUsed);
    }

    log.info('[lambdaRouter] Lambda invocation successful', {
      userId,
      workspaceId,
      model: modelId,
      creditsUsed,
      isWithinFreeLimit,
      responseTime,
    });

    return {
      success: true,
      response: lambdaResult,
      tier: modelId,
      creditsUsed,
      isWithinFreeLimit,
    };
  } catch (error) {
    log.error('[lambdaRouter] Lambda invocation failed', {
      userId,
      workspaceId,
      error: error.message,
      responseTime: Date.now() - startTime,
    });

    // Log failed usage
    try {
      await aiModelCreditService.logUsage(userId, workspaceId, preferredModel, {
        success: false,
        errorMessage: error.message,
      });
    } catch (e) {
      log.warn('Failed to log failed usage', { error: e.message });
    }

    return {
      success: false,
      error: 'Lambda invocation failed',
      message: error.message,
    };
  }
}

// ── Get user credits ──────────────────────────────────────────────────────────

async function getUserCredits(userId, workspaceId) {
  try {
    const result = await query(
      `SELECT 
        COALESCE(SUM(CASE WHEN credits_remaining > 0 THEN credits_remaining ELSE 0 END), 0) as total_credits
       FROM user_credits
       WHERE user_id = $1 AND workspace_id = $2`,
      [userId, workspaceId]
    );

    return parseFloat(result.rows[0]?.total_credits || 0);
  } catch (error) {
    log.error('Error getting user credits', { userId, workspaceId, error: error.message });
    return 0;
  }
}

// ── Deduct credits ────────────────────────────────────────────────────────────

async function deductCredits(userId, workspaceId, amount) {
  try {
    // Get today's credits record
    const today = new Date().toISOString().split('T')[0];
    
    const result = await query(
      `UPDATE user_credits
       SET credits_remaining = credits_remaining - $1,
           credits_used = credits_used + $2,
           updated_at = NOW()
       WHERE user_id = $3 AND workspace_id = $4 AND date = $5
       RETURNING credits_remaining`,
      [amount, amount, userId, workspaceId, today]
    );

    if (result.rows.length === 0) {
      log.warn('No credits record found for today', { userId, workspaceId, date: today });
      return false;
    }

    log.info('[lambdaRouter] Credits deducted', {
      userId,
      workspaceId,
      amount,
      creditsRemaining: result.rows[0].credits_remaining,
    });

    return true;
  } catch (error) {
    log.error('Error deducting credits', { userId, workspaceId, amount, error: error.message });
    throw error;
  }
}

// ── Build system prompt ───────────────────────────────────────────────────────

function buildSystemPrompt(mode, enabledSkills) {
  let prompt = 'You are a helpful AI assistant with access to workspace tools.';

  // Add mode-specific instructions
  if (mode === 'thinking') {
    prompt += '\n\nShow your reasoning process step-by-step before providing the final answer.';
  } else if (mode === 'tasks') {
    prompt += '\n\nBreak down complex requests into subtasks and execute them sequentially.';
  }

  // Add skill-specific instructions
  if (enabledSkills && enabledSkills.length > 0) {
    prompt += '\n\nEnabled skills:';
    if (enabledSkills.includes('code-review')) {
      prompt += '\n- Code Review: Analyze code for bugs, performance issues, and security vulnerabilities.';
    }
    if (enabledSkills.includes('data-analysis')) {
      prompt += '\n- Data Analysis: Analyze datasets and generate actionable insights.';
    }
    if (enabledSkills.includes('content-writing')) {
      prompt += '\n- Content Writing: Generate high-quality content for various platforms.';
    }
    if (enabledSkills.includes('research')) {
      prompt += '\n- Research: Gather information and create comprehensive summaries.';
    }
    if (enabledSkills.includes('task-breakdown')) {
      prompt += '\n- Task Breakdown: Split complex tasks into manageable subtasks.';
    }
  }

  return prompt;
}

// ── Get credit rates ──────────────────────────────────────────────────────────

function getCreditRates() {
  const rates = {};
  for (const [modelId, config] of Object.entries(MODEL_CONFIG)) {
    rates[modelId] = config.creditRate;
  }
  return rates;
}

// ── Get free limits ───────────────────────────────────────────────────────────

function getFreeLimits() {
  const limits = {};
  for (const [modelId, config] of Object.entries(MODEL_CONFIG)) {
    limits[modelId] = config.freeLimit;
  }
  return limits;
}

// ── Validate configuration ────────────────────────────────────────────────────

function validateConfiguration() {
  const missingArns = [];
  const missingFunctions = [];

  for (const [modelId, config] of Object.entries(MODEL_CONFIG)) {
    if (!config.lambdaArn && !config.lambdaFunction) {
      missingFunctions.push(`LAMBDA_FUNCTION_${modelId.toUpperCase()}`);
    }
  }

  if (missingFunctions.length > 0) {
    return {
      valid: false,
      errors: [`Missing Lambda functions: ${missingFunctions.join(', ')}`],
    };
  }

  return {
    valid: true,
    models: Object.keys(MODEL_CONFIG),
    creditRates: getCreditRates(),
    freeLimits: getFreeLimits(),
  };
}

module.exports = {
  getAvailableTiers,
  selectModelTier,
  invokeWithFallback,
  getUserCredits,
  deductCredits,
  getCreditRates,
  getFreeLimits,
  validateConfiguration,
};
