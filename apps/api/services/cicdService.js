/**
 * CI/CD Service
 * 
 * Handles GitHub/GitLab webhook registration and automated builds.
 * Manages app versions and build history.
 * 
 * Validates: Requirements 25.1, 25.2, 25.3, 25.4, 25.5
 */

const crypto = require('crypto');
const { pool } = require('../config/db');
const encryptionService = require('./encryptionService');

const GITHUB_WEBHOOK_EVENTS = ['push'];
const GITLAB_WEBHOOK_EVENTS = ['push_events'];

/**
 * Register webhook on GitHub repository
 */
async function registerGitHubWebhook(repoOwner, repoName, accessToken, webhookUrl) {
  try {
    const webhookSecret = crypto.randomBytes(32).toString('hex');
    
    const response = await fetch(
      `https://api.github.com/repos/${repoOwner}/${repoName}/hooks`,
      {
        method: 'POST',
        headers: {
          'Authorization': `token ${accessToken}`,
          'Accept': 'application/vnd.github.v3+json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          name: 'web',
          active: true,
          events: GITHUB_WEBHOOK_EVENTS,
          config: {
            url: webhookUrl,
            content_type: 'json',
            secret: webhookSecret,
            insecure_ssl: '0',
          },
        }),
      }
    );

    if (!response.ok) {
      const error = await response.text();
      console.error('[CICDService] GitHub webhook registration failed:', error);
      throw new Error(`GitHub webhook registration failed: ${response.status}`);
    }

    const webhook = await response.json();
    
    return {
      provider: 'github',
      webhook_id: webhook.id.toString(),
      webhook_secret: webhookSecret,
      webhook_url: webhookUrl,
    };
  } catch (error) {
    console.error('[CICDService] Error registering GitHub webhook:', error);
    throw error;
  }
}

/**
 * Register webhook on GitLab repository
 */
async function registerGitLabWebhook(projectId, accessToken, webhookUrl) {
  try {
    const webhookSecret = crypto.randomBytes(32).toString('hex');
    
    const response = await fetch(
      `https://gitlab.com/api/v4/projects/${projectId}/hooks`,
      {
        method: 'POST',
        headers: {
          'PRIVATE-TOKEN': accessToken,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          url: webhookUrl,
          push_events: true,
          push_events_branch_filter: 'main',
          token: webhookSecret,
          wiki_page_events: false,
          deployment_events: false,
          job_events: false,
          pipeline_events: false,
          issues_events: false,
          confidential_issues_events: false,
          merge_requests_events: false,
          wiki_page_events: false,
          release_events: false,
        }),
      }
    );

    if (!response.ok) {
      const error = await response.text();
      console.error('[CICDService] GitLab webhook registration failed:', error);
      throw new Error(`GitLab webhook registration failed: ${response.status}`);
    }

    const webhook = await response.json();
    
    return {
      provider: 'gitlab',
      webhook_id: webhook.id.toString(),
      webhook_secret: webhookSecret,
      webhook_url: webhookUrl,
    };
  } catch (error) {
    console.error('[CICDService] Error registering GitLab webhook:', error);
    throw error;
  }
}

/**
 * Create app version record
 */
async function createAppVersion(appId, commitHash, buildStatus = 'pending', buildLogs = null) {
  try {
    const result = await pool.query(
      `INSERT INTO app_versions (app_id, commit_hash, build_status, build_logs, created_at)
       VALUES ($1, $2, $3, $4, NOW())
       RETURNING id, app_id, commit_hash, build_status, created_at`,
      [appId, commitHash, buildStatus, buildLogs]
    );

    return result.rows[0];
  } catch (error) {
    console.error('[CICDService] Error creating app version:', error);
    throw error;
  }
}

/**
 * Update app version build status
 */
async function updateAppVersionStatus(versionId, buildStatus, buildLogs = null, artifactUrl = null) {
  try {
    const result = await pool.query(
      `UPDATE app_versions 
       SET build_status = $1, build_logs = $2, artifact_url = $3, published_at = NOW()
       WHERE id = $4
       RETURNING id, app_id, build_status, published_at`,
      [buildStatus, buildLogs, artifactUrl, versionId]
    );

    return result.rows[0];
  } catch (error) {
    console.error('[CICDService] Error updating app version:', error);
    throw error;
  }
}

/**
 * Get app version history
 */
async function getAppVersionHistory(appId, limit = 20) {
  try {
    const result = await pool.query(
      `SELECT id, app_id, version, commit_hash, build_status, build_logs, artifact_url, created_at, published_at
       FROM app_versions
       WHERE app_id = $1
       ORDER BY created_at DESC
       LIMIT $2`,
      [appId, limit]
    );

    return result.rows;
  } catch (error) {
    console.error('[CICDService] Error fetching app version history:', error);
    throw error;
  }
}

/**
 * Store webhook configuration
 */
async function storeWebhookConfig(appId, provider, webhookId, webhookSecret, repositoryUrl, branch = 'main') {
  try {
    const encryptedSecret = encryptionService.encrypt(webhookSecret);
    
    const result = await pool.query(
      `INSERT INTO app_webhooks (app_id, provider, webhook_id, webhook_secret, repository_url, branch, is_active, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, true, NOW())
       ON CONFLICT (app_id, provider) DO UPDATE SET
         webhook_id = $3,
         webhook_secret = $4,
         is_active = true
       RETURNING id, app_id, provider, webhook_id`,
      [appId, provider, webhookId, encryptedSecret, repositoryUrl, branch]
    );

    return result.rows[0];
  } catch (error) {
    console.error('[CICDService] Error storing webhook config:', error);
    throw error;
  }
}

/**
 * Get webhook configuration
 */
async function getWebhookConfig(appId, provider) {
  try {
    const result = await pool.query(
      `SELECT id, app_id, provider, webhook_id, webhook_secret, repository_url, branch, is_active
       FROM app_webhooks
       WHERE app_id = $1 AND provider = $2`,
      [appId, provider]
    );

    if (result.rows.length === 0) return null;

    const webhook = result.rows[0];
    webhook.webhook_secret = encryptionService.decrypt(webhook.webhook_secret);
    
    return webhook;
  } catch (error) {
    console.error('[CICDService] Error fetching webhook config:', error);
    throw error;
  }
}

/**
 * Disable webhook
 */
async function disableWebhook(appId, provider) {
  try {
    await pool.query(
      `UPDATE app_webhooks SET is_active = false WHERE app_id = $1 AND provider = $2`,
      [appId, provider]
    );
  } catch (error) {
    console.error('[CICDService] Error disabling webhook:', error);
    throw error;
  }
}

module.exports = {
  registerGitHubWebhook,
  registerGitLabWebhook,
  createAppVersion,
  updateAppVersionStatus,
  getAppVersionHistory,
  storeWebhookConfig,
  getWebhookConfig,
  disableWebhook,
  GITHUB_WEBHOOK_EVENTS,
  GITLAB_WEBHOOK_EVENTS,
};
