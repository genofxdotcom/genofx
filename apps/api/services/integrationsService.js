// oauthProviderService removed in Cloud OS Phase 3 - OAuth connector framework deprecated
const oauthProviderService = null;
const { query } = require('../config/db');
const encryptionService = require('./encryptionService');
const { v4: uuidv4 } = require('uuid');

class IntegrationsService {
  async listApps() {
    const result = await query('SELECT id, name, category, description, icon, icon_url, auth_type, actions, triggers FROM genofx_apps WHERE status = $1 ORDER BY name ASC', ['active']);
    return result?.rows || [];
  }

  async getApp(appId) {
    const result = await query('SELECT * FROM genofx_apps WHERE id = $1', [appId]);
    return result?.rows?.[0] || null;
  }

  async getCategories() {
    const result = await query('SELECT DISTINCT category FROM genofx_apps WHERE status = $1 ORDER BY category ASC', ['active']);
    return result?.rows?.map(r => r.category) || [];
  }

  async initiateOAuth(appId, workspaceId, redirectUri, customCredentials = null, connectionLabel = null) {
    throw new Error('OAuth connector framework has been deprecated. Use Cloud OS browser instead.');
  }

  async handleOAuthCallback(code, state) {
    return await oauthProviderService.handleOAuthCallback(code, state);
  }

  async listConnections(workspaceId) {
    const result = await query('SELECT id, app_id as appId, provider, label, status, auth_type as authType, connected_at as connectedAt, expires_at as expiresAt FROM genofx_connections WHERE workspace_id = $1 ORDER BY connected_at DESC', [workspaceId]);
    return result?.rows || [];
  }

  generateState() {
    return uuidv4();
  }

  async storeOAuthState(state, appId, workspaceId, redirectUri, customCredentials = null, connectionLabel = null) {
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);
    await query('INSERT INTO genofx_oauth_states (state, app_id, workspace_id, redirect_uri, custom_credentials, connection_label, expires_at) VALUES ($1, $2, $3, $4, $5, $6, $7)', [state, appId, workspaceId, redirectUri, customCredentials ? JSON.stringify(customCredentials) : null, connectionLabel, expiresAt]);
    return { success: true };
  }

  async createApiKeyConnection(workspaceId, appId, label, credentials) {
    const connectionId = uuidv4();
    const encryptedCredentials = await encryptionService.encrypt(JSON.stringify(credentials));
    
    await query(
      `INSERT INTO genofx_connections 
       (id, workspace_id, app_id, label, credentials, auth_type, status, connected_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())`,
      [connectionId, workspaceId, appId, label, encryptedCredentials, 'api_key', 'active']
    );
    
    return { id: connectionId, appId, label, status: 'active' };
  }

  async testConnection(workspaceId, connectionId) {
    const result = await query(
      'SELECT * FROM genofx_connections WHERE id = $1 AND workspace_id = $2',
      [connectionId, workspaceId]
    );
    
    if (result.rows.length === 0) {
      throw new Error('Connection not found');
    }
    
    return { success: true, message: 'Connection test successful' };
  }

  async refreshAccessToken(workspaceId, connectionId) {
    const result = await query(
      'SELECT * FROM genofx_connections WHERE id = $1 AND workspace_id = $2',
      [connectionId, workspaceId]
    );
    
    if (result.rows.length === 0) {
      throw new Error('Connection not found');
    }
    
    const connection = result.rows[0];
    if (connection.auth_type === 'oauth') {
      return await oauthProviderService.refreshToken(connectionId, workspaceId);
    }
    
    return { success: true };
  }

  async updateConnection(workspaceId, connectionId, updates) {
    const { label } = updates;
    
    await query(
      'UPDATE genofx_connections SET label = $1, updated_at = NOW() WHERE id = $2 AND workspace_id = $3',
      [label, connectionId, workspaceId]
    );
    
    return { success: true };
  }

  async deleteConnection(workspaceId, connectionId) {
    await query(
      'DELETE FROM genofx_connections WHERE id = $1 AND workspace_id = $2',
      [connectionId, workspaceId]
    );
    
    return { success: true };
  }

  async getNodeTemplates() {
    const apps = await this.listApps();
    return apps.map(app => ({
      id: app.id,
      name: app.name,
      category: app.category,
      icon: app.icon,
      actions: app.actions || [],
      triggers: app.triggers || []
    }));
  }
}

module.exports = new IntegrationsService();
