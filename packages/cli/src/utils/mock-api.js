/**
 * Mock API for local testing
 * Simulates MCP responses without requiring real API connection
 */

const chalk = require('chalk');

class MockAPI {
  constructor() {
    this.mockData = {
      functions: [
        { id: 'func-1', name: 'hello-world', status: 'active', runtime: 'javascript', created_at: '2024-01-15T10:30:00Z' },
        { id: 'func-2', name: 'api-handler', status: 'active', runtime: 'typescript', created_at: '2024-01-20T14:45:00Z' },
        { id: 'func-3', name: 'cron-job', status: 'inactive', runtime: 'javascript', created_at: '2024-01-25T09:15:00Z' }
      ],
      pages: [
        { id: 'site-1', name: 'portfolio', status: 'published', domain: 'portfolio.genofx.app', created_at: '2024-01-10T11:20:00Z' },
        { id: 'site-2', name: 'docs', status: 'published', domain: 'docs.genofx.app', created_at: '2024-01-12T16:30:00Z' },
        { id: 'site-3', name: 'blog', status: 'building', domain: 'blog.genofx.app', created_at: '2024-01-18T13:45:00Z' }
      ],
      hosting: [
        { id: 'app-1', name: 'dashboard', status: 'running', framework: 'nextjs', ram_limit_mb: 512, created_at: '2024-01-05T09:00:00Z' },
        { id: 'app-2', name: 'api-server', status: 'running', framework: 'express', ram_limit_mb: 1024, created_at: '2024-01-08T14:20:00Z' },
        { id: 'app-3', name: 'admin-panel', status: 'sleeping', framework: 'react', ram_limit_mb: 256, created_at: '2024-01-22T10:10:00Z' }
      ]
    };
  }

  async mcpCall(method, params = {}) {
    console.log(chalk.gray(`[MOCK] MCP call: ${method}`));
    
    // Simulate network delay
    await new Promise(resolve => setTimeout(resolve, 100));
    
    switch (method) {
      case 'ping':
        return {};
        
      case 'tools/list':
        return {
          tools: [
            { name: 'functions_list', description: 'List all your serverless functions.' },
            { name: 'pages_list', description: 'List your published static sites.' },
            { name: 'hosting_list', description: 'List your hosted apps.' }
          ]
        };
        
      case 'tools/call':
        return this.mockToolCall(params.name, params.arguments || {});
        
      default:
        throw new Error(`Mock API: Unknown method ${method}`);
    }
  }

  // Match real API interface
  async callTool(toolName, argumentsObj = {}) {
    const result = await this.mcpCall('tools/call', {
      name: toolName,
      arguments: argumentsObj
    });
    
    // The MCP returns content array, we need to extract the data
    if (result && result.content && result.content[0]) {
      try {
        const content = result.content[0];
        if (content.type === 'text') {
          const parsed = JSON.parse(content.text);
          // Return in consistent format: { data: ... }
          return { data: parsed };
        }
      } catch (error) {
        // If parsing fails, return the raw result
        return result;
      }
    }
    
    return result;
  }

  mockToolCall(toolName, args) {
    let response;
    
    switch (toolName) {
      case 'functions_list':
        response = {
          ok: true,
          status: 200,
          data: this.mockData.functions.slice(0, args.limit || 50)
        };
        break;
        
      case 'pages_list':
        response = {
          ok: true,
          status: 200,
          data: this.mockData.pages.slice(0, args.limit || 50)
        };
        break;
        
      case 'hosting_list':
        response = {
          ok: true,
          status: 200,
          data: this.mockData.hosting.slice(0, args.limit || 50)
        };
        break;
        
      case 'pages_get':
        const page = this.mockData.pages.find(p => p.id === args.id);
        response = {
          ok: !!page,
          status: page ? 200 : 404,
          data: page || null
        };
        break;
        
      case 'hosting_get':
        const app = this.mockData.hosting.find(a => a.id === args.id);
        response = {
          ok: !!app,
          status: app ? 200 : 404,
          data: app || null
        };
        break;
        
      case 'pages_deploy':
      case 'hosting_redeploy':
      case 'hosting_sleep':
      case 'hosting_wake':
        response = {
          ok: true,
          status: 200,
          data: { success: true, message: 'Operation completed' }
        };
        break;
        
      case 'hosting_logs':
        response = {
          ok: true,
          status: 200,
          data: [
            { timestamp: new Date().toISOString(), level: 'info', message: 'Application started' },
            { timestamp: new Date(Date.now() - 5000).toISOString(), level: 'info', message: 'Health check passed' },
            { timestamp: new Date(Date.now() - 10000).toISOString(), level: 'info', message: 'Connected to database' }
          ].slice(0, args.limit || 100)
        };
        break;
        
      default:
        response = {
          ok: false,
          status: 404,
          data: { error: `Tool ${toolName} not implemented in mock` }
        };
        break;
    }
    
    // Return in MCP format
    return {
      content: [{ 
        type: 'text', 
        text: JSON.stringify(response.data)  // Just the data array
      }],
      isError: !response.ok
    };
  }

  async checkAuth() {
    console.log(chalk.gray('[MOCK] Auth check passed'));
    return true;
  }

  refreshCredentials() {
    // No-op in mock
  }
}

module.exports = new MockAPI();