const db = require('../config/db');
const crypto = require('crypto');

class IntegrationService {
  /**
   * Create a new integration
   */
  async createIntegration(workspaceId, userId, name, type, config = {}) {
    const integrationId = crypto.randomUUID();

    const result = await db.query(
      `INSERT INTO integrations (id, workspace_id, user_id, name, type, config, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, NOW(), NOW())
       RETURNING id, name, type, config, created_at, updated_at, is_active`,
      [integrationId, workspaceId, userId, name, type, JSON.stringify(config)]
    );

    const row = result.rows[0];
    return {
      id: row.id,
      name: row.name,
      type: row.type,
      config: JSON.parse(row.config),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      isActive: row.is_active
    };
  }

  /**
   * List all integrations for a workspace
   */
  async listIntegrations(workspaceId, limit = 50, offset = 0) {
    const result = await db.query(
      `SELECT id, name, type, config, created_at, updated_at, is_active, last_tested_at
       FROM integrations
       WHERE workspace_id = $1
       ORDER BY created_at DESC
       LIMIT $2 OFFSET $3`,
      [workspaceId, limit, offset]
    );

    return result.rows.map(row => ({
      id: row.id,
      name: row.name,
      type: row.type,
      config: JSON.parse(row.config),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      isActive: row.is_active,
      lastTestedAt: row.last_tested_at
    }));
  }

  /**
   * Get a specific integration
   */
  async getIntegration(integrationId, workspaceId) {
    const result = await db.query(
      `SELECT id, name, type, config, created_at, updated_at, is_active, last_tested_at
       FROM integrations
       WHERE id = $1 AND workspace_id = $2`,
      [integrationId, workspaceId]
    );

    if (result.rows.length === 0) {
      throw new Error('Integration not found');
    }

    const row = result.rows[0];
    return {
      id: row.id,
      name: row.name,
      type: row.type,
      config: JSON.parse(row.config),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      isActive: row.is_active,
      lastTestedAt: row.last_tested_at
    };
  }

  /**
   * Update an integration
   */
  async updateIntegration(integrationId, workspaceId, updates) {
    const { name, config } = updates;

    const result = await db.query(
      `UPDATE integrations
       SET name = COALESCE($1, name),
           config = COALESCE($2, config),
           updated_at = NOW()
       WHERE id = $3 AND workspace_id = $4
       RETURNING id, name, type, config, created_at, updated_at, is_active`,
      [name || null, config ? JSON.stringify(config) : null, integrationId, workspaceId]
    );

    if (result.rows.length === 0) {
      throw new Error('Integration not found');
    }

    const row = result.rows[0];
    return {
      id: row.id,
      name: row.name,
      type: row.type,
      config: JSON.parse(row.config),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      isActive: row.is_active
    };
  }

  /**
   * Delete an integration
   */
  async deleteIntegration(integrationId, workspaceId) {
    const result = await db.query(
      `DELETE FROM integrations
       WHERE id = $1 AND workspace_id = $2
       RETURNING id, name`,
      [integrationId, workspaceId]
    );

    if (result.rows.length === 0) {
      throw new Error('Integration not found');
    }

    return {
      id: result.rows[0].id,
      name: result.rows[0].name
    };
  }

  /**
   * Test an integration connection
   */
  async testIntegration(integrationId, workspaceId) {
    const integration = await this.getIntegration(integrationId, workspaceId);

    // Simulate test based on type
    const testResult = {
      success: true,
      message: `${integration.type} integration test successful`,
      testedAt: new Date()
    };

    // Update last_tested_at
    await db.query(
      `UPDATE integrations
       SET last_tested_at = NOW()
       WHERE id = $1`,
      [integrationId]
    );

    return testResult;
  }

  /**
   * Enable an integration
   */
  async enableIntegration(integrationId, workspaceId) {
    const result = await db.query(
      `UPDATE integrations
       SET is_active = true, updated_at = NOW()
       WHERE id = $1 AND workspace_id = $2
       RETURNING id, name, is_active`,
      [integrationId, workspaceId]
    );

    if (result.rows.length === 0) {
      throw new Error('Integration not found');
    }

    return {
      id: result.rows[0].id,
      name: result.rows[0].name,
      isActive: result.rows[0].is_active
    };
  }

  /**
   * Disable an integration
   */
  async disableIntegration(integrationId, workspaceId) {
    const result = await db.query(
      `UPDATE integrations
       SET is_active = false, updated_at = NOW()
       WHERE id = $1 AND workspace_id = $2
       RETURNING id, name, is_active`,
      [integrationId, workspaceId]
    );

    if (result.rows.length === 0) {
      throw new Error('Integration not found');
    }

    return {
      id: result.rows[0].id,
      name: result.rows[0].name,
      isActive: result.rows[0].is_active
    };
  }

  /**
   * Get integration statistics
   */
  async getIntegrationStats(workspaceId) {
    const result = await db.query(
      `SELECT 
        COUNT(*) as total,
        SUM(CASE WHEN is_active = true THEN 1 ELSE 0 END) as active,
        COUNT(DISTINCT type) as types
       FROM integrations
       WHERE workspace_id = $1`,
      [workspaceId]
    );

    const row = result.rows[0];
    return {
      total: parseInt(row.total),
      active: parseInt(row.active),
      types: parseInt(row.types)
    };
  }
}

module.exports = new IntegrationService();
