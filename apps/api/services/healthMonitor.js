/**
 * Health Monitor Service
 * Monitors connector health and status
 * Tracks connection status and provides notifications
 * 
 * Validates: Requirements 14.1, 14.2, 14.3, 14.4, 14.5, 14.6
 */

const { v4: uuidv4 } = require('uuid');
const EventEmitter = require('events');

class HealthMonitor extends EventEmitter {
  constructor(db) {
    super();
    if (!db) {
      throw new Error('Database connection is required');
    }
    this.db = db;
    this.statusCache = new Map();
    this.periodicChecks = new Map();
  }

  /**
   * Test connection to a connector
   * @param {string} connectorId - Connector ID
   * @param {Object} credentials - Connector credentials
   * @param {Object} options - Test options
   * @returns {Promise<Object>} Test result
   */
  async testConnection(connectorId, credentials, options = {}) {
    if (!connectorId) {
      throw new Error('Connector ID is required');
    }
    if (!credentials || typeof credentials !== 'object') {
      throw new Error('Valid credentials object is required');
    }

    try {
      // Simulate connection test
      // In production, this would actually test the connection
      const testResult = {
        success: true,
        connectorId,
        timestamp: new Date(),
        message: 'Connection successful',
        responseTime: Math.random() * 1000, // Simulated response time
      };

      // If useTestData is true, use mock response
      if (options.useTestData) {
        testResult.message = 'Test connection successful (using test data)';
        testResult.sampleData = this._generateMockResponse(connectorId);
      }

      return testResult;
    } catch (error) {
      return {
        success: false,
        connectorId,
        timestamp: new Date(),
        message: error.message,
        error: error.message,
      };
    }
  }

  /**
   * Record connector status
   * @param {string} connectorId - Connector ID
   * @param {string} workspaceId - Workspace ID
   * @param {string} status - Status (connected, error, disconnected)
   * @param {Object} metadata - Additional metadata
   * @returns {Promise<Object>} Recorded status
   */
  async recordStatus(connectorId, workspaceId, status, metadata = {}) {
    if (!connectorId) {
      throw new Error('Connector ID is required');
    }
    if (!workspaceId) {
      throw new Error('Workspace ID is required');
    }
    if (!status) {
      throw new Error('Status is required');
    }

    const validStatuses = ['connected', 'error', 'disconnected', 'testing'];
    if (!validStatuses.includes(status)) {
      throw new Error(`Invalid status. Must be one of: ${validStatuses.join(', ')}`);
    }

    try {
      const statusId = uuidv4();
      const now = new Date();

      // Store in cache
      const cacheKey = `${workspaceId}:${connectorId}`;
      this.statusCache.set(cacheKey, {
        id: statusId,
        connectorId,
        workspaceId,
        status,
        metadata,
        recordedAt: now,
      });

      // Store in database
      const result = await this.db.query(
        `INSERT INTO connector_status 
         (id, workspace_id, connector_id, status, metadata, recorded_at)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (workspace_id, connector_id) DO UPDATE SET
         status = EXCLUDED.status,
         metadata = EXCLUDED.metadata,
         recorded_at = EXCLUDED.recorded_at,
         updated_at = NOW()
         RETURNING *`,
        [statusId, workspaceId, connectorId, status, JSON.stringify(metadata), now]
      );

      if (result.rows && result.rows.length > 0) {
        return result.rows[0];
      }

      return {
        id: statusId,
        connectorId,
        workspaceId,
        status,
        metadata,
        recordedAt: now,
      };
    } catch (error) {
      throw new Error(`Failed to record status: ${error.message}`);
    }
  }

  /**
   * Get current status of a connector
   * @param {string} connectorId - Connector ID
   * @param {string} workspaceId - Workspace ID
   * @returns {Promise<Object>} Current status
   */
  async getStatus(connectorId, workspaceId) {
    if (!connectorId) {
      throw new Error('Connector ID is required');
    }
    if (!workspaceId) {
      throw new Error('Workspace ID is required');
    }

    try {
      // Check cache first
      const cacheKey = `${workspaceId}:${connectorId}`;
      const cached = this.statusCache.get(cacheKey);
      if (cached) {
        return cached;
      }

      // Query database
      const result = await this.db.query(
        `SELECT * FROM connector_status 
         WHERE workspace_id = $1 AND connector_id = $2
         ORDER BY recorded_at DESC
         LIMIT 1`,
        [workspaceId, connectorId]
      );

      if (result.rows && result.rows.length > 0) {
        const status = result.rows[0];
        // Cache the result
        this.statusCache.set(cacheKey, status);
        return status;
      }

      return null;
    } catch (error) {
      throw new Error(`Failed to get status: ${error.message}`);
    }
  }

  /**
   * Start periodic health check for a connector
   * @param {string} connectorId - Connector ID
   * @param {string} workspaceId - Workspace ID
   * @param {Object} credentials - Connector credentials
   * @param {number} intervalMs - Check interval in milliseconds (default: 5 minutes)
   * @returns {string} Check ID
   */
  startPeriodicHealthCheck(connectorId, workspaceId, credentials, intervalMs = 300000) {
    if (!connectorId) {
      throw new Error('Connector ID is required');
    }
    if (!workspaceId) {
      throw new Error('Workspace ID is required');
    }
    if (!credentials || typeof credentials !== 'object') {
      throw new Error('Valid credentials object is required');
    }
    if (intervalMs < 60000) {
      throw new Error('Interval must be at least 60 seconds');
    }

    const checkId = uuidv4();
    const cacheKey = `${workspaceId}:${connectorId}`;

    // Stop existing check if any
    if (this.periodicChecks.has(cacheKey)) {
      const existingCheck = this.periodicChecks.get(cacheKey);
      clearInterval(existingCheck.intervalId);
    }

    // Perform initial check
    this.testConnection(connectorId, credentials)
      .then((result) => {
        const status = result.success ? 'connected' : 'error';
        return this.recordStatus(connectorId, workspaceId, status, {
          message: result.message,
          responseTime: result.responseTime,
        });
      })
      .catch((error) => {
        console.error(`Initial health check failed for ${connectorId}:`, error.message);
      });

    // Schedule periodic checks
    const intervalId = setInterval(() => {
      this.testConnection(connectorId, credentials)
        .then((result) => {
          const status = result.success ? 'connected' : 'error';
          return this.recordStatus(connectorId, workspaceId, status, {
            message: result.message,
            responseTime: result.responseTime,
          });
        })
        .then((statusRecord) => {
          // Emit status change event
          this.emit('statusChange', {
            connectorId,
            workspaceId,
            status: statusRecord.status,
            timestamp: statusRecord.recorded_at,
          });
        })
        .catch((error) => {
          console.error(`Periodic health check failed for ${connectorId}:`, error.message);
        });
    }, intervalMs);

    // Store check info
    this.periodicChecks.set(cacheKey, {
      checkId,
      connectorId,
      workspaceId,
      intervalId,
      intervalMs,
      startedAt: new Date(),
    });

    return checkId;
  }

  /**
   * Stop periodic health check
   * @param {string} connectorId - Connector ID
   * @param {string} workspaceId - Workspace ID
   * @returns {boolean} Whether check was stopped
   */
  stopPeriodicHealthCheck(connectorId, workspaceId) {
    if (!connectorId) {
      throw new Error('Connector ID is required');
    }
    if (!workspaceId) {
      throw new Error('Workspace ID is required');
    }

    const cacheKey = `${workspaceId}:${connectorId}`;
    const check = this.periodicChecks.get(cacheKey);

    if (check) {
      clearInterval(check.intervalId);
      this.periodicChecks.delete(cacheKey);
      return true;
    }

    return false;
  }

  /**
   * Get all active periodic checks
   * @returns {Array} List of active checks
   */
  getActiveChecks() {
    const checks = [];
    for (const [, check] of this.periodicChecks) {
      checks.push({
        checkId: check.checkId,
        connectorId: check.connectorId,
        workspaceId: check.workspaceId,
        intervalMs: check.intervalMs,
        startedAt: check.startedAt,
      });
    }
    return checks;
  }

  /**
   * Subscribe to status change notifications
   * @param {Function} callback - Callback function
   * @returns {Function} Unsubscribe function
   */
  onStatusChange(callback) {
    if (typeof callback !== 'function') {
      throw new Error('Callback must be a function');
    }

    this.on('statusChange', callback);

    // Return unsubscribe function
    return () => {
      this.removeListener('statusChange', callback);
    };
  }

  /**
   * Get status history for a connector
   * @param {string} connectorId - Connector ID
   * @param {string} workspaceId - Workspace ID
   * @param {number} limit - Number of records to return
   * @returns {Promise<Array>} Status history
   */
  async getStatusHistory(connectorId, workspaceId, limit = 100) {
    if (!connectorId) {
      throw new Error('Connector ID is required');
    }
    if (!workspaceId) {
      throw new Error('Workspace ID is required');
    }
    if (limit < 1 || limit > 1000) {
      throw new Error('Limit must be between 1 and 1000');
    }

    try {
      const result = await this.db.query(
        `SELECT * FROM connector_status 
         WHERE workspace_id = $1 AND connector_id = $2
         ORDER BY recorded_at DESC
         LIMIT $3`,
        [workspaceId, connectorId, limit]
      );

      return result.rows || [];
    } catch (error) {
      throw new Error(`Failed to get status history: ${error.message}`);
    }
  }

  /**
   * Clear old status records
   * @param {number} daysOld - Delete records older than this many days
   * @returns {Promise<number>} Number of records deleted
   */
  async clearOldStatusRecords(daysOld = 30) {
    if (daysOld < 1) {
      throw new Error('Days old must be at least 1');
    }

    try {
      const result = await this.db.query(
        `DELETE FROM connector_status 
         WHERE recorded_at < NOW() - INTERVAL '1 day' * $1`,
        [daysOld]
      );

      return result.rowCount || 0;
    } catch (error) {
      throw new Error(`Failed to clear old records: ${error.message}`);
    }
  }

  /**
   * Generate mock response for test data
   * @private
   */
  _generateMockResponse(connectorId) {
    const mockResponses = {
      stripe: {
        account_id: 'acct_test_123456',
        balance: 10000,
        currency: 'usd',
      },
      postgresql: {
        version: '13.0',
        databases: ['test_db', 'production_db'],
        connections: 5,
      },
      salesforce: {
        instance_url: 'https://test.salesforce.com',
        org_id: '00D50000000IZ3Z',
        user_id: '00550000001SZ1Z',
      },
    };

    return mockResponses[connectorId] || {
      status: 'connected',
      timestamp: new Date().toISOString(),
    };
  }

  /**
   * Stop all periodic checks
   */
  stopAllChecks() {
    for (const [, check] of this.periodicChecks) {
      clearInterval(check.intervalId);
    }
    this.periodicChecks.clear();
    this.statusCache.clear();
  }
}

module.exports = HealthMonitor;
