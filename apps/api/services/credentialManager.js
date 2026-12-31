/**
 * Credential Manager Service
 * Manages workspace-level connector credentials with encryption, storage, and retrieval
 * Provides workspace-level isolation and credential lifecycle management
 * 
 * Validates: Requirements 1.1, 1.2, 1.3, 1.4
 */

const { v4: uuidv4 } = require('uuid');
const encryptionService = require('./encryptionService');

/**
 * CredentialManager class
 * Handles all credential operations with encryption and workspace isolation
 */
class CredentialManager {
  /**
   * Initialize CredentialManager with database connection
   * 
   * @param {Object} db - Database connection pool
   */
  constructor(db) {
    if (!db) {
      throw new Error('Database connection is required');
    }
    this.db = db;
  }

  /**
   * Store a new connector credential with encryption
   * 
   * Requirement 1.1: Store credential encrypted with workspace-level encryption keys
   * 
   * @param {string} workspaceId - Workspace ID for isolation
   * @param {string} connectorId - Connector ID (e.g., 'stripe', 'postgresql')
   * @param {string} name - Friendly name for the credential
   * @param {Object} credentials - Credential object to encrypt (e.g., { apiKey: '...', secret: '...' })
   * @param {string} authMethod - Authentication method (e.g., 'api_key', 'oauth', 'connection_string')
   * @param {string} userId - User ID who created the credential
   * @returns {Promise<Object>} - { id, workspace_id, connector_id, name, status, created_at }
   * @throws {Error} - If validation fails or encryption fails
   */
  async storeCredential(workspaceId, connectorId, name, credentials, authMethod, userId) {
    // Validate inputs
    if (!workspaceId || typeof workspaceId !== 'string') {
      throw new Error('Valid workspace ID is required');
    }
    if (!connectorId || typeof connectorId !== 'string') {
      throw new Error('Valid connector ID is required');
    }
    if (!name || typeof name !== 'string') {
      throw new Error('Credential name is required');
    }
    if (!credentials || typeof credentials !== 'object') {
      throw new Error('Credentials object is required');
    }
    if (!authMethod || typeof authMethod !== 'string') {
      throw new Error('Authentication method is required');
    }
    if (!userId || typeof userId !== 'string') {
      throw new Error('User ID is required');
    }

    try {
      // Serialize credentials to JSON for encryption
      const credentialsJson = JSON.stringify(credentials);

      // Encrypt credentials
      const encrypted = await encryptionService.encrypt(credentialsJson);

      // Generate unique ID
      const id = uuidv4();
      const now = new Date().toISOString();

      // Store in database
      const query = `
        INSERT INTO connector_credentials (
          id, workspace_id, connector_id, name, credentials, 
          encryption_key_id, auth_method, status, created_at, updated_at, created_by
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
        RETURNING id, workspace_id, connector_id, name, status, created_at
      `;

      const encryptedData = `${encrypted.iv}:${encrypted.ciphertext}:${encrypted.authTag}`;

      const result = await this.db.query(query, [
        id,
        workspaceId,
        connectorId,
        name,
        encryptedData,
        encrypted.keyId || 'default',
        authMethod,
        'active',
        now,
        now,
        userId,
      ]);

      if (result.rows.length === 0) {
        throw new Error('Failed to store credential');
      }

      return result.rows[0];
    } catch (error) {
      if (error.message.includes('unique constraint')) {
        throw new Error(`Credential with name "${name}" already exists for this connector in this workspace`);
      }
      throw error;
    }
  }

  /**
   * Retrieve a credential by ID with decryption
   * 
   * Requirement 1.2: Retrieve workspace-level credentials and make available to apps
   * 
   * @param {string} credentialId - Credential ID
   * @param {string} workspaceId - Workspace ID for isolation verification
   * @returns {Promise<Object>} - { id, workspace_id, connector_id, name, credentials, auth_method, status, ... }
   * @throws {Error} - If credential not found or decryption fails
   */
  async retrieveCredential(credentialId, workspaceId) {
    if (!credentialId || typeof credentialId !== 'string') {
      throw new Error('Valid credential ID is required');
    }
    if (!workspaceId || typeof workspaceId !== 'string') {
      throw new Error('Valid workspace ID is required');
    }

    try {
      // Fetch from database with workspace isolation
      const query = `
        SELECT * FROM connector_credentials 
        WHERE id = $1 AND workspace_id = $2
      `;

      const result = await this.db.query(query, [credentialId, workspaceId]);

      if (result.rows.length === 0) {
        throw new Error('Credential not found or access denied');
      }

      const row = result.rows[0];

      // Decrypt credentials
      const decryptedJson = await encryptionService.decrypt(row.credentials);
      const decryptedCredentials = JSON.parse(decryptedJson);

      // Return credential with decrypted data
      return {
        ...row,
        credentials: decryptedCredentials,
      };
    } catch (error) {
      if (error.message.includes('Credential not found')) {
        throw error;
      }
      throw new Error('Failed to retrieve credential');
    }
  }

  /**
   * Update an existing credential
   * 
   * Requirement 1.3: Update encrypted value and invalidate cached credentials
   * 
   * @param {string} credentialId - Credential ID
   * @param {string} workspaceId - Workspace ID for isolation
   * @param {Object} updates - Fields to update (name, credentials, auth_method)
   * @param {string} userId - User ID who updated the credential
   * @returns {Promise<Object>} - Updated credential (without decrypted data)
   * @throws {Error} - If credential not found or update fails
   */
  async updateCredential(credentialId, workspaceId, updates, userId) {
    if (!credentialId || typeof credentialId !== 'string') {
      throw new Error('Valid credential ID is required');
    }
    if (!workspaceId || typeof workspaceId !== 'string') {
      throw new Error('Valid workspace ID is required');
    }
    if (!updates || typeof updates !== 'object') {
      throw new Error('Updates object is required');
    }
    if (!userId || typeof userId !== 'string') {
      throw new Error('User ID is required');
    }

    try {
      // Verify credential exists
      const existingResult = await this.db.query(
        'SELECT * FROM connector_credentials WHERE id = $1 AND workspace_id = $2',
        [credentialId, workspaceId]
      );

      if (existingResult.rows.length === 0) {
        throw new Error('Credential not found or access denied');
      }

      // Build update query dynamically
      const updateFields = [];
      const updateValues = [];
      let paramCount = 1;

      if (updates.name !== undefined) {
        updateFields.push(`name = $${paramCount}`);
        updateValues.push(updates.name);
        paramCount++;
      }

      if (updates.credentials !== undefined) {
        // Encrypt new credentials
        const credentialsJson = JSON.stringify(updates.credentials);
        const encrypted = await encryptionService.encrypt(credentialsJson);
        const encryptedData = `${encrypted.iv}:${encrypted.ciphertext}:${encrypted.authTag}`;

        updateFields.push(`credentials = $${paramCount}`);
        updateValues.push(encryptedData);
        paramCount++;

        updateFields.push(`encryption_key_id = $${paramCount}`);
        updateValues.push(encrypted.keyId || 'default');
        paramCount++;
      }

      if (updates.auth_method !== undefined) {
        updateFields.push(`auth_method = $${paramCount}`);
        updateValues.push(updates.auth_method);
        paramCount++;
      }

      // Always update timestamp
      updateFields.push(`updated_at = $${paramCount}`);
      updateValues.push(new Date().toISOString());
      paramCount++;

      // Add WHERE clause
      updateFields.push(`WHERE id = $${paramCount} AND workspace_id = $${paramCount + 1}`);
      updateValues.push(credentialId, workspaceId);

      const query = `
        UPDATE connector_credentials 
        SET ${updateFields.slice(0, -1).join(', ')}
        ${updateFields[updateFields.length - 1]}
        RETURNING id, workspace_id, connector_id, name, status, updated_at
      `;

      const result = await this.db.query(query, updateValues);

      if (result.rows.length === 0) {
        throw new Error('Failed to update credential');
      }

      return result.rows[0];
    } catch (error) {
      if (error.message.includes('Credential not found')) {
        throw error;
      }
      throw new Error('Failed to update credential');
    }
  }

  /**
   * Delete a credential
   * 
   * Requirement 1.4: Remove credential and revoke access for all apps
   * 
   * @param {string} credentialId - Credential ID
   * @param {string} workspaceId - Workspace ID for isolation
   * @returns {Promise<Object>} - { success: true, deleted_at }
   * @throws {Error} - If credential not found or deletion fails
   */
  async deleteCredential(credentialId, workspaceId) {
    if (!credentialId || typeof credentialId !== 'string') {
      throw new Error('Valid credential ID is required');
    }
    if (!workspaceId || typeof workspaceId !== 'string') {
      throw new Error('Valid workspace ID is required');
    }

    try {
      // Delete credential
      const query = `
        DELETE FROM connector_credentials 
        WHERE id = $1 AND workspace_id = $2
        RETURNING id
      `;

      const result = await this.db.query(query, [credentialId, workspaceId]);

      if (result.rows.length === 0) {
        throw new Error('Credential not found or access denied');
      }

      // TODO: Revoke permissions for all apps using this credential
      // This would be implemented in the PermissionManager service

      return {
        success: true,
        deleted_at: new Date().toISOString(),
      };
    } catch (error) {
      if (error.message.includes('Credential not found')) {
        throw error;
      }
      throw new Error('Failed to delete credential');
    }
  }

  /**
   * List credentials in a workspace with filtering
   * 
   * Requirement 1.2: Retrieve all workspace-level credentials
   * 
   * @param {string} workspaceId - Workspace ID for isolation
   * @param {Object} options - Filter options
   *   - connectorId: Filter by connector ID
   *   - status: Filter by status (active, error, expired)
   *   - limit: Number of results (default: 20, max: 100)
   *   - offset: Pagination offset (default: 0)
   * @returns {Promise<Object>} - { credentials: [...], total, limit, offset }
   * @throws {Error} - If query fails
   */
  async listCredentials(workspaceId, options = {}) {
    if (!workspaceId || typeof workspaceId !== 'string') {
      throw new Error('Valid workspace ID is required');
    }

    try {
      const limit = Math.min(options.limit || 20, 100);
      const offset = options.offset || 0;

      // Build WHERE clause
      const whereConditions = ['workspace_id = $1'];
      const queryParams = [workspaceId];
      let paramCount = 2;

      if (options.connectorId) {
        whereConditions.push(`connector_id = $${paramCount}`);
        queryParams.push(options.connectorId);
        paramCount++;
      }

      if (options.status) {
        whereConditions.push(`status = $${paramCount}`);
        queryParams.push(options.status);
        paramCount++;
      }

      const whereClause = whereConditions.join(' AND ');

      // Get total count
      const countQuery = `SELECT COUNT(*) as total FROM connector_credentials WHERE ${whereClause}`;
      const countResult = await this.db.query(countQuery, queryParams);
      const total = parseInt(countResult.rows[0].total, 10);

      // Get paginated results (without decrypted credentials for performance)
      const query = `
        SELECT id, workspace_id, connector_id, name, auth_method, status, 
               last_tested_at, last_tested_status, created_at, updated_at
        FROM connector_credentials 
        WHERE ${whereClause}
        ORDER BY created_at DESC
        LIMIT $${paramCount} OFFSET $${paramCount + 1}
      `;

      queryParams.push(limit, offset);

      const result = await this.db.query(query, queryParams);

      return {
        credentials: result.rows,
        total,
        limit,
        offset,
      };
    } catch (error) {
      throw new Error('Failed to list credentials');
    }
  }

  /**
   * Get credential by connector ID and name (for quick lookup)
   * 
   * @param {string} workspaceId - Workspace ID
   * @param {string} connectorId - Connector ID
   * @param {string} name - Credential name
   * @returns {Promise<Object>} - Credential with decrypted data
   * @throws {Error} - If not found
   */
  async getCredentialByName(workspaceId, connectorId, name) {
    if (!workspaceId || !connectorId || !name) {
      throw new Error('Workspace ID, connector ID, and name are required');
    }

    try {
      const query = `
        SELECT * FROM connector_credentials 
        WHERE workspace_id = $1 AND connector_id = $2 AND name = $3
      `;

      const result = await this.db.query(query, [workspaceId, connectorId, name]);

      if (result.rows.length === 0) {
        throw new Error('Credential not found');
      }

      const row = result.rows[0];

      // Decrypt credentials
      const decryptedJson = await encryptionService.decrypt(row.credentials);
      const decryptedCredentials = JSON.parse(decryptedJson);

      return {
        ...row,
        credentials: decryptedCredentials,
      };
    } catch (error) {
      if (error.message.includes('Credential not found')) {
        throw error;
      }
      throw new Error('Failed to retrieve credential');
    }
  }

  /**
   * Update credential status (e.g., after health check)
   * 
   * @param {string} credentialId - Credential ID
   * @param {string} workspaceId - Workspace ID
   * @param {string} status - New status (active, error, expired)
   * @param {string} statusMessage - Optional status message
   * @returns {Promise<Object>} - Updated credential
   */
  async updateCredentialStatus(credentialId, workspaceId, status, statusMessage = null) {
    if (!credentialId || !workspaceId || !status) {
      throw new Error('Credential ID, workspace ID, and status are required');
    }

    try {
      const query = `
        UPDATE connector_credentials 
        SET status = $1, last_tested_at = $2, last_tested_status = $3, updated_at = $4
        WHERE id = $5 AND workspace_id = $6
        RETURNING id, workspace_id, connector_id, name, status, last_tested_at, last_tested_status
      `;

      const result = await this.db.query(query, [
        status,
        new Date().toISOString(),
        statusMessage,
        new Date().toISOString(),
        credentialId,
        workspaceId,
      ]);

      if (result.rows.length === 0) {
        throw new Error('Credential not found');
      }

      return result.rows[0];
    } catch (error) {
      throw new Error('Failed to update credential status');
    }
  }

  /**
   * Check if a credential exists
   * 
   * @param {string} credentialId - Credential ID
   * @param {string} workspaceId - Workspace ID
   * @returns {Promise<boolean>} - True if exists
   */
  async credentialExists(credentialId, workspaceId) {
    if (!credentialId || !workspaceId) {
      return false;
    }

    try {
      const result = await this.db.query(
        'SELECT id FROM connector_credentials WHERE id = $1 AND workspace_id = $2',
        [credentialId, workspaceId]
      );

      return result.rows.length > 0;
    } catch (error) {
      return false;
    }
  }

  /**
   * Count credentials in workspace
   * 
   * @param {string} workspaceId - Workspace ID
   * @param {string} connectorId - Optional connector ID filter
   * @returns {Promise<number>} - Count of credentials
   */
  async countCredentials(workspaceId, connectorId = null) {
    if (!workspaceId) {
      throw new Error('Workspace ID is required');
    }

    try {
      let query = 'SELECT COUNT(*) as count FROM connector_credentials WHERE workspace_id = $1';
      const params = [workspaceId];

      if (connectorId) {
        query += ' AND connector_id = $2';
        params.push(connectorId);
      }

      const result = await this.db.query(query, params);
      return parseInt(result.rows[0].count, 10);
    } catch (error) {
      throw new Error('Failed to count credentials');
    }
  }
}

module.exports = CredentialManager;
