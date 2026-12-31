const db = require('../config/db');

class ApiAnalyticsService {
  /**
   * Get usage analytics for a date range
   */
  async getUsageAnalytics(workspaceId, startDate, endDate) {
    const result = await db.query(
      `SELECT 
        DATE(created_at) as date,
        COUNT(*) as requests,
        SUM(CASE WHEN success = false THEN 1 ELSE 0 END) as errors,
        AVG(CASE WHEN response_time IS NOT NULL THEN response_time ELSE 0 END) as avgResponseTime
       FROM api_usage_logs
       WHERE workspace_id = $1 AND created_at >= $2 AND created_at <= $3
       GROUP BY DATE(created_at)
       ORDER BY date ASC`,
      [workspaceId, startDate, endDate]
    );

    return result.rows.map(row => ({
      date: row.date,
      requests: parseInt(row.requests),
      errors: parseInt(row.errors),
      avgResponseTime: parseFloat(row.avgResponseTime) || 0
    }));
  }

  /**
   * Get token usage analytics
   */
  async getTokenUsageAnalytics(workspaceId, startDate, endDate) {
    const result = await db.query(
      `SELECT 
        DATE(created_at) as date,
        COUNT(*) as totalUsage,
        SUM(CASE WHEN success = true THEN 1 ELSE 0 END) as successfulUsage,
        SUM(CASE WHEN success = false THEN 1 ELSE 0 END) as failedUsage
       FROM api_key_usage_logs l
       JOIN api_keys k ON l.api_key_id = k.id
       WHERE k.workspace_id = $1 AND l.created_at >= $2 AND l.created_at <= $3
       GROUP BY DATE(created_at)
       ORDER BY date ASC`,
      [workspaceId, startDate, endDate]
    );

    return result.rows.map(row => ({
      date: row.date,
      totalUsage: parseInt(row.totalUsage),
      successfulUsage: parseInt(row.successfulUsage),
      failedUsage: parseInt(row.failedUsage)
    }));
  }

  /**
   * Get integration usage analytics
   */
  async getIntegrationUsageAnalytics(workspaceId, startDate, endDate) {
    const result = await db.query(
      `SELECT 
        i.id,
        i.name,
        i.type,
        COUNT(*) as usageCount,
        SUM(CASE WHEN l.success = true THEN 1 ELSE 0 END) as successCount,
        SUM(CASE WHEN l.success = false THEN 1 ELSE 0 END) as failureCount,
        MAX(l.created_at) as lastUsed
       FROM integrations i
       LEFT JOIN integration_logs l ON i.id = l.integration_id AND l.created_at >= $2 AND l.created_at <= $3
       WHERE i.workspace_id = $1
       GROUP BY i.id, i.name, i.type
       ORDER BY usageCount DESC`,
      [workspaceId, startDate, endDate]
    );

    return result.rows.map(row => ({
      id: row.id,
      name: row.name,
      type: row.type,
      usageCount: parseInt(row.usageCount) || 0,
      successCount: parseInt(row.successCount) || 0,
      failureCount: parseInt(row.failureCount) || 0,
      lastUsed: row.lastUsed
    }));
  }

  /**
   * Get webhook usage analytics
   */
  async getWebhookUsageAnalytics(workspaceId, startDate, endDate) {
    const result = await db.query(
      `SELECT 
        w.id,
        w.name,
        COUNT(*) as triggerCount,
        SUM(CASE WHEN l.success = true THEN 1 ELSE 0 END) as successCount,
        SUM(CASE WHEN l.success = false THEN 1 ELSE 0 END) as failureCount,
        MAX(l.created_at) as lastTriggered
       FROM webhooks w
       LEFT JOIN webhook_logs l ON w.id = l.webhook_id AND l.created_at >= $2 AND l.created_at <= $3
       WHERE w.workspace_id = $1
       GROUP BY w.id, w.name
       ORDER BY triggerCount DESC`,
      [workspaceId, startDate, endDate]
    );

    return result.rows.map(row => ({
      id: row.id,
      name: row.name,
      triggerCount: parseInt(row.triggerCount) || 0,
      successCount: parseInt(row.successCount) || 0,
      failureCount: parseInt(row.failureCount) || 0,
      lastTriggered: row.lastTriggered
    }));
  }

  /**
   * Get CLI token usage analytics
   */
  async getCliTokenUsageAnalytics(workspaceId, startDate, endDate) {
    const result = await db.query(
      `SELECT 
        DATE(created_at) as date,
        COUNT(*) as totalUsage,
        SUM(CASE WHEN success = true THEN 1 ELSE 0 END) as successfulUsage,
        SUM(CASE WHEN success = false THEN 1 ELSE 0 END) as failedUsage
       FROM token_usage_logs l
       JOIN cli_tokens t ON l.token_id = t.id
       WHERE t.workspace_id = $1 AND l.created_at >= $2 AND l.created_at <= $3
       GROUP BY DATE(created_at)
       ORDER BY date ASC`,
      [workspaceId, startDate, endDate]
    );

    return result.rows.map(row => ({
      date: row.date,
      totalUsage: parseInt(row.totalUsage),
      successfulUsage: parseInt(row.successfulUsage),
      failedUsage: parseInt(row.failedUsage)
    }));
  }

  /**
   * Get overall API statistics
   */
  async getApiStatistics(workspaceId) {
    const result = await db.query(
      `SELECT 
        COUNT(DISTINCT DATE(created_at)) as activeDays,
        COUNT(*) as totalRequests,
        SUM(CASE WHEN success = false THEN 1 ELSE 0 END) as totalErrors,
        AVG(CASE WHEN response_time IS NOT NULL THEN response_time ELSE 0 END) as avgResponseTime,
        MAX(created_at) as lastRequest
       FROM api_usage_logs
       WHERE workspace_id = $1`,
      [workspaceId]
    );

    const row = result.rows[0];
    return {
      activeDays: parseInt(row.activeDays) || 0,
      totalRequests: parseInt(row.totalRequests) || 0,
      totalErrors: parseInt(row.totalErrors) || 0,
      avgResponseTime: parseFloat(row.avgResponseTime) || 0,
      lastRequest: row.lastRequest,
      errorRate: row.totalRequests > 0 ? (parseInt(row.totalErrors) / parseInt(row.totalRequests) * 100).toFixed(2) : 0
    };
  }

  /**
   * Log API usage
   */
  async logApiUsage(workspaceId, endpoint, method, statusCode, responseTime, success = true, errorMessage = null) {
    await db.query(
      `INSERT INTO api_usage_logs (workspace_id, endpoint, method, status_code, response_time, success, error_message, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())`,
      [workspaceId, endpoint, method, statusCode, responseTime, success, errorMessage]
    );
  }

  /**
   * Get top endpoints by usage
   */
  async getTopEndpoints(workspaceId, limit = 10) {
    const result = await db.query(
      `SELECT 
        endpoint,
        method,
        COUNT(*) as usageCount,
        SUM(CASE WHEN success = false THEN 1 ELSE 0 END) as errorCount,
        AVG(response_time) as avgResponseTime
       FROM api_usage_logs
       WHERE workspace_id = $1
       GROUP BY endpoint, method
       ORDER BY usageCount DESC
       LIMIT $2`,
      [workspaceId, limit]
    );

    return result.rows.map(row => ({
      endpoint: row.endpoint,
      method: row.method,
      usageCount: parseInt(row.usageCount),
      errorCount: parseInt(row.errorCount),
      avgResponseTime: parseFloat(row.avgResponseTime) || 0
    }));
  }

  /**
   * Get error rate by endpoint
   */
  async getErrorRateByEndpoint(workspaceId) {
    const result = await db.query(
      `SELECT 
        endpoint,
        method,
        COUNT(*) as totalRequests,
        SUM(CASE WHEN success = false THEN 1 ELSE 0 END) as errorCount,
        (SUM(CASE WHEN success = false THEN 1 ELSE 0 END)::float / COUNT(*) * 100) as errorRate
       FROM api_usage_logs
       WHERE workspace_id = $1
       GROUP BY endpoint, method
       ORDER BY errorRate DESC`,
      [workspaceId]
    );

    return result.rows.map(row => ({
      endpoint: row.endpoint,
      method: row.method,
      totalRequests: parseInt(row.totalRequests),
      errorCount: parseInt(row.errorCount),
      errorRate: parseFloat(row.errorRate).toFixed(2)
    }));
  }

  /**
   * Get response time statistics
   */
  async getResponseTimeStats(workspaceId) {
    const result = await db.query(
      `SELECT 
        MIN(response_time) as minResponseTime,
        MAX(response_time) as maxResponseTime,
        AVG(response_time) as avgResponseTime,
        PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY response_time) as medianResponseTime,
        PERCENTILE_CONT(0.95) WITHIN GROUP (ORDER BY response_time) as p95ResponseTime,
        PERCENTILE_CONT(0.99) WITHIN GROUP (ORDER BY response_time) as p99ResponseTime
       FROM api_usage_logs
       WHERE workspace_id = $1 AND response_time IS NOT NULL`,
      [workspaceId]
    );

    const row = result.rows[0];
    return {
      minResponseTime: parseFloat(row.minResponseTime) || 0,
      maxResponseTime: parseFloat(row.maxResponseTime) || 0,
      avgResponseTime: parseFloat(row.avgResponseTime) || 0,
      medianResponseTime: parseFloat(row.medianResponseTime) || 0,
      p95ResponseTime: parseFloat(row.p95ResponseTime) || 0,
      p99ResponseTime: parseFloat(row.p99ResponseTime) || 0
    };
  }
}

module.exports = new ApiAnalyticsService();
