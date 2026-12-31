/**
 * Resource Validation Service
 * Task 4.8: Implement Resource Validation
 * 
 * Validates app and connector scopes during publishing
 */

const db = require('../config/database');

// ─── Valid Scopes ─────────────────────────────────────────────────────────────

const VALID_APP_SCOPES = [
  // Frame scopes
  'frame:read',
  'frame:write',
  'frame:delete',
  
  // Data scopes
  'data:read',
  'data:write',
  'data:delete',
  
  // Workspace scopes
  'workspace:read',
  'workspace:write',
  'workspace:members:read',
  'workspace:members:write',
  
  // Storage scopes
  'storage:read',
  'storage:write',
  'storage:delete',
  
  // Workflow scopes
  'workflow:read',
  'workflow:execute',
  'workflow:write',
  'workflow:delete',
  
  // Notification scopes
  'notification:read',
  'notification:write',
  
  // Auth scopes
  'auth:user',
  'auth:email',
  'auth:profile',
  
  // Integration scopes
  'integration:read',
  'integration:write',
  'integration:execute',
  
  // Files scopes
  'files:read',
  'files:write',
  'files:delete',
  
  // Calendar scopes
  'calendar:read',
  'calendar:write',
  
  // Email scopes
  'email:read',
  'email:write',
  'email:send',
  
  // Users scopes
  'users:read',
  'users:write',
  
  // Plugin scopes
  'plugin:install',
  'plugin:execute',
  'plugin:manage'
];

const SENSITIVE_SCOPES = [
  'frame:delete',
  'data:delete',
  'workspace:write',
  'workspace:members:write',
  'storage:delete',
  'workflow:write',
  'workflow:delete',
  'users:write',
  'plugin:install',
  'plugin:manage'
];

const CONNECTOR_SCOPES = {
  'google-calendar': [
    'calendar.events.read',
    'calendar.events.write'
  ],
  'github': [
    'repo',
    'repo:read',
    'user'
  ],
  'slack': [
    'chat:write',
    'channels:read',
    'users:read'
  ],
  'stripe': [
    'read_write',
    'read_only'
  ]
};

// ─── Validation Functions ──────────────────────────────────────────────────────

/**
 * Validate app scopes
 * @param {string[]} scopes - Array of scopes to validate
 * @returns {Object} Validation result
 */
function validateAppScopes(scopes) {
  if (!Array.isArray(scopes)) {
    return {
      valid: false,
      errors: ['Scopes must be an array']
    };
  }

  const errors = [];
  const warnings = [];
  const sensitiveScopes = [];

  for (const scope of scopes) {
    // Check if scope is valid
    if (!VALID_APP_SCOPES.includes(scope)) {
      errors.push(`Invalid scope: "${scope}"`);
    }

    // Check if scope is sensitive
    if (SENSITIVE_SCOPES.includes(scope)) {
      sensitiveScopes.push(scope);
    }

    // Check for deprecated scopes
    if (scope.includes('deprecated')) {
      warnings.push(`Scope "${scope}" is deprecated`);
    }
  }

  // Check for conflicting scopes
  if (scopes.includes('data:read') && scopes.includes('data:write')) {
    warnings.push('Both data:read and data:write requested. Consider using only data:write');
  }

  if (scopes.includes('workspace:read') && scopes.includes('workspace:write')) {
    warnings.push('Both workspace:read and workspace:write requested. Consider using only workspace:write');
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    sensitiveScopes,
    scopeCount: scopes.length,
    sensitiveCount: sensitiveScopes.length
  };
}

/**
 * Validate connector scopes
 * @param {string} connectorId - Connector ID
 * @param {string[]} scopes - Array of scopes to validate
 * @returns {Object} Validation result
 */
function validateConnectorScopes(connectorId, scopes) {
  if (!Array.isArray(scopes)) {
    return {
      valid: false,
      errors: [`Scopes for connector "${connectorId}" must be an array`]
    };
  }

  const validScopes = CONNECTOR_SCOPES[connectorId];
  if (!validScopes) {
    return {
      valid: false,
      errors: [`Unknown connector: "${connectorId}"`]
    };
  }

  const errors = [];
  const warnings = [];

  for (const scope of scopes) {
    if (!validScopes.includes(scope)) {
      errors.push(`Invalid scope for ${connectorId}: "${scope}"`);
    }
  }

  // Check if required scopes are present
  const requiredScopes = {
    'google-calendar': ['calendar.events.read'],
    'github': ['repo'],
    'slack': ['chat:write'],
    'stripe': ['read_write']
  };

  const required = requiredScopes[connectorId] || [];
  for (const requiredScope of required) {
    if (!scopes.includes(requiredScope)) {
      warnings.push(`Recommended scope not included: "${requiredScope}"`);
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    scopeCount: scopes.length
  };
}

/**
 * Validate all scopes for an app
 * @param {Object} app - App object with scopes and connectors
 * @returns {Object} Comprehensive validation result
 */
function validateAllScopes(app) {
  const result = {
    valid: true,
    appScopes: {},
    connectorScopes: {},
    errors: [],
    warnings: [],
    summary: {}
  };

  // Validate app scopes
  if (app.scopes && Array.isArray(app.scopes)) {
    result.appScopes = validateAppScopes(app.scopes);
    if (!result.appScopes.valid) {
      result.valid = false;
      result.errors.push(...result.appScopes.errors);
    }
    result.warnings.push(...(result.appScopes.warnings || []));
  }

  // Validate connector scopes
  if (app.connectors && Array.isArray(app.connectors)) {
    result.connectorScopes = {};
    for (const connector of app.connectors) {
      const connectorId = connector.id || connector;
      const connectorScopes = connector.scopes || [];
      
      result.connectorScopes[connectorId] = validateConnectorScopes(connectorId, connectorScopes);
      
      if (!result.connectorScopes[connectorId].valid) {
        result.valid = false;
        result.errors.push(...result.connectorScopes[connectorId].errors);
      }
      result.warnings.push(...(result.connectorScopes[connectorId].warnings || []));
    }
  }

  // Generate summary
  result.summary = {
    totalErrors: result.errors.length,
    totalWarnings: result.warnings.length,
    appScopesCount: app.scopes ? app.scopes.length : 0,
    sensitiveScopesCount: result.appScopes.sensitiveCount || 0,
    connectorsCount: app.connectors ? app.connectors.length : 0,
    canPublish: result.valid
  };

  return result;
}

/**
 * Check if app can be published
 * @param {string} appId - App ID
 * @returns {Object} Publishing eligibility
 */
async function checkPublishingEligibility(appId) {
  try {
    const result = await db.query(
      `SELECT id, name, scopes, connectors, status, created_at
       FROM genofx_apps
       WHERE id = $1`,
      [appId]
    );

    if (result.rows.length === 0) {
      return {
        eligible: false,
        errors: ['App not found']
      };
    }

    const app = result.rows[0];
    const validation = validateAllScopes(app);

    return {
      eligible: validation.valid,
      validation,
      app: {
        id: app.id,
        name: app.name,
        status: app.status,
        createdAt: app.created_at
      }
    };
  } catch (error) {
    console.error('Error checking publishing eligibility:', error);
    return {
      eligible: false,
      errors: ['Failed to check publishing eligibility']
    };
  }
}

/**
 * Get validation report for publishing
 * @param {string} appId - App ID
 * @returns {Object} Detailed validation report
 */
async function getValidationReport(appId) {
  try {
    const eligibility = await checkPublishingEligibility(appId);

    if (!eligibility.eligible) {
      return {
        status: 'blocked',
        reason: 'Validation failed',
        errors: eligibility.errors || eligibility.validation.errors,
        warnings: eligibility.validation.warnings || [],
        summary: eligibility.validation.summary || {}
      };
    }

    return {
      status: 'approved',
      reason: 'All validations passed',
      errors: [],
      warnings: eligibility.validation.warnings || [],
      summary: eligibility.validation.summary || {},
      recommendations: generateRecommendations(eligibility.validation)
    };
  } catch (error) {
    console.error('Error generating validation report:', error);
    return {
      status: 'error',
      reason: 'Failed to generate validation report',
      errors: [error.message]
    };
  }
}

/**
 * Generate recommendations based on validation
 * @param {Object} validation - Validation result
 * @returns {string[]} Array of recommendations
 */
function generateRecommendations(validation) {
  const recommendations = [];

  if (validation.appScopes.sensitiveCount > 5) {
    recommendations.push('Consider reducing the number of sensitive scopes requested');
  }

  if (validation.appScopes.sensitiveCount > 0) {
    recommendations.push('Document why each sensitive scope is needed in your app description');
  }

  if (validation.connectorScopes && Object.keys(validation.connectorScopes).length > 3) {
    recommendations.push('Consider limiting the number of connectors your app uses');
  }

  if (validation.warnings && validation.warnings.length > 0) {
    recommendations.push('Review and address all warnings before publishing');
  }

  if (!recommendations.length) {
    recommendations.push('Your app is ready for publishing!');
  }

  return recommendations;
}

/**
 * Block publishing if validation fails
 * @param {string} appId - App ID
 * @returns {Object} Result
 */
async function blockPublishingIfInvalid(appId) {
  const eligibility = await checkPublishingEligibility(appId);

  if (!eligibility.eligible) {
    return {
      blocked: true,
      reason: 'Validation failed',
      errors: eligibility.validation.errors,
      message: 'Cannot publish app with invalid scopes. Please fix the following issues:'
    };
  }

  return {
    blocked: false,
    message: 'App passed validation and can be published'
  };
}

// ─── Exports ──────────────────────────────────────────────────────────────────

module.exports = {
  validateAppScopes,
  validateConnectorScopes,
  validateAllScopes,
  checkPublishingEligibility,
  getValidationReport,
  generateRecommendations,
  blockPublishingIfInvalid,
  VALID_APP_SCOPES,
  SENSITIVE_SCOPES,
  CONNECTOR_SCOPES
};
