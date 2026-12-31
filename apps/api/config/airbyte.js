/**
 * Airbyte Configuration
 * Configures connection to Airbyte instance for connector management
 */

module.exports = {
  airbyte: {
    baseUrl: process.env.AIRBYTE_BASE_URL || 'http://localhost:8000',
    apiKey: process.env.AIRBYTE_API_KEY || '',
    workspaceId: process.env.AIRBYTE_WORKSPACE_ID || '',
    timeout: 30000,
    retries: 3,
    enabled: !!process.env.AIRBYTE_BASE_URL
  }
};
