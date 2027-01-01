const axios = require('axios');
const config = require('../config');

// Use mock API in development/test mode
const useMock = process.env.NODE_ENV === 'test' || process.env.GENOFX_CLI_MOCK === 'true';

class GenofXAPI {
  constructor() {
    this.baseURL = config.getApiUrl();
    this.token = process.env.GENOFX_API_TOKEN || config.getToken();
    this.workspaceId = config.getWorkspaceId();
    
    this.client = axios.create({
      baseURL: this.baseURL,
      timeout: 150000,
      headers: {
        'User-Agent': 'GenofX-CLI/0.2.1'
      }
    });

    // Add request interceptor for auth
    this.client.interceptors.request.use((request) => {
      if (this.token) {
        request.headers.Authorization = `Bearer ${this.token}`;
      }
      
      if (this.workspaceId) {
        request.headers['x-workspace-id'] = this.workspaceId;
      }
      
      return request;
    });

    // Add response interceptor for error handling
    this.client.interceptors.response.use(
      (response) => response,
      (error) => {
        if (error.response) {
          const { status, data } = error.response;
          
          if (status === 401) {
            throw new Error('Authentication failed. Please run "genofx auth login"');
          }
          
          if (status === 403) {
            throw new Error('Permission denied. Check your workspace access.');
          }
          
          if (status === 429) {
            throw new Error('Rate limit exceeded. Please try again later.');
          }
          
          const message = data?.error || data?.message || error.message;
          throw new Error(`API Error (${status}): ${message}`);
        }
        
        if (error.code === 'ECONNREFUSED') {
          throw new Error('Cannot connect to GenofX API. Check your network connection.');
        }
        
        throw error;
      }
    );
  }

  // MCP JSON-RPC call
  async mcpCall(method, params = {}) {
    try {
      const response = await this.client.post('/api/mcp', {
        jsonrpc: '2.0',
        id: Date.now(),
        method,
        params
      });

      return response.data.result;
    } catch (error) {
      throw new Error(`MCP call failed: ${error.message}`);
    }
  }

  // Direct REST API call (for endpoints not in MCP)
  async restCall(method, path, data = null) {
    try {
      const response = await this.client({
        method,
        url: path,
        data
      });

      return response.data;
    } catch (error) {
      throw new Error(`REST API call failed: ${error.message}`);
    }
  }

  // List MCP tools
  async listTools() {
    return this.mcpCall('tools/list');
  }

  // Call MCP tool
  async callTool(toolName, argumentsObj = {}) {
    const result = await this.mcpCall('tools/call', {
      name: toolName,
      arguments: argumentsObj
    });
    
    // A refused call comes back with isError: true. Surface the server message instead of reporting success.
    if (result && result.isError) {
      const t = result.content && result.content[0] && result.content[0].text;
      let msg = t || 'Tool call failed';
      try { msg = JSON.parse(t).error || msg; } catch {}
      throw new Error(msg);
    }
    // The MCP returns content array, we need to extract the data
    if (result && result.content && result.content[0]) {
      try {
        const content = result.content[0];
        if (content.type === 'text') {
          const parsed = JSON.parse(content.text);
          // Return in consistent format: { data: ... }
          // List tools return one wrapper object ({ sites: [...] }, { functions: [...] }, { apps: [...] }).
          // Commands read `data` as the list itself, so unwrap a single array field.
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            const arrays = Object.values(parsed).filter(Array.isArray);
            if (arrays.length === 1) return { data: arrays[0], raw: parsed };
          }
          return { data: parsed };
        }
      } catch (error) {
        // If parsing fails, return the raw result
        return result;
      }
    }
    
    return result;
  }

  // Check if authenticated
  async checkAuth() {
    if (!this.token) {
      throw new Error('Not authenticated. Please run "genofx auth login"');
    }
    
    if (!this.workspaceId) {
      throw new Error('No workspace selected. Please run "genofx auth workspace set <id>"');
    }
    
    try {
      // Try a simple MCP call to verify auth
      await this.mcpCall('ping');
      return true;
    } catch (error) {
      throw new Error(`Authentication check failed: ${error.message}`);
    }
  }

  // Update token and workspace from config
  refreshCredentials() {
    this.token = process.env.GENOFX_API_TOKEN || config.getToken();
    this.workspaceId = config.getWorkspaceId();
    
    // Update axios instance headers
    this.client.interceptors.request.clear();
    this.client.interceptors.request.use((request) => {
      if (this.token) {
        request.headers.Authorization = `Bearer ${this.token}`;
      }
      
      if (this.workspaceId) {
        request.headers['x-workspace-id'] = this.workspaceId;
      }
      
      return request;
    });
  }
}

// Conditional export based on environment
if (useMock) {
  console.log('⚠️  Using mock API for testing');
  module.exports = require('./mock-api');
} else {
  module.exports = new GenofXAPI();
}