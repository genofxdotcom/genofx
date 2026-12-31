/**
 * OAuth Service
 * Handles OAuth connections for GitHub and GitLab
 */

export interface OAuthConnection {
  id: string;
  provider: 'github' | 'gitlab';
  status: 'connected' | 'disconnected' | 'error';
  connectedRepository?: string;
  connectedAt?: string;
  lastRefreshed?: string;
  accessToken?: string;
  refreshToken?: string;
  expiresAt?: string;
}

interface OAuthProvider {
  id: string;
  name: string;
  type: 'github' | 'gitlab';
  clientId: string;
  authUrl: string;
  tokenUrl: string;
  scopes: string[];
}

export interface DeploymentHistory {
  id: string;
  name: string;
  status: 'success' | 'failed' | 'pending';
  timestamp: string;
  provider: 'github' | 'gitlab';
  repository: string;
  branch: string;
  commitHash: string;
  message?: string;
}

class OAuthService {
  private baseUrl = (import.meta as any).env?.VITE_API_BASE || 'https://api.genofx.com/api';

  /**
   * Get OAuth connections for workspace
   */
  async getConnections(workspaceId: string): Promise<OAuthConnection[]> {
    try {
      const response = await fetch(
        `${this.baseUrl}/oauth/connections?workspaceId=${workspaceId}`,
        {
          headers: {
            'Authorization': `Bearer ${this.getAuthToken()}`,
          },
        }
      );

      if (!response.ok) {
        throw new Error(`Failed to fetch OAuth connections: ${response.statusText}`);
      }

      const data = await response.json();
      return data.connections || [];
    } catch (error) {
      console.error('Error fetching OAuth connections:', error);
      throw error;
    }
  }

  /**
   * Get OAuth connection by ID
   */
  async getConnection(connectionId: string): Promise<OAuthConnection> {
    try {
      const response = await fetch(
        `${this.baseUrl}/oauth/connections/${connectionId}`,
        {
          headers: {
            'Authorization': `Bearer ${this.getAuthToken()}`,
          },
        }
      );

      if (!response.ok) {
        throw new Error(`Failed to fetch OAuth connection: ${response.statusText}`);
      }

      return await response.json();
    } catch (error) {
      console.error('Error fetching OAuth connection:', error);
      throw error;
    }
  }

  /**
   * Initiate OAuth connection
   */
  async initiateConnection(
    workspaceId: string,
    provider: 'github' | 'gitlab'
  ): Promise<{ authUrl: string; state: string }> {
    try {
      const redirectUri = `${window.location.origin}/oauth/callback`;
      const response = await fetch(
        `${this.baseUrl}/oauth/connect/${provider}?redirect_uri=${encodeURIComponent(redirectUri)}&workspaceId=${workspaceId}`,
        {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${this.getAuthToken()}`,
          },
        }
      );

      if (!response.ok) {
        throw new Error(`Failed to initiate OAuth connection: ${response.statusText}`);
      }

      return await response.json();
    } catch (error) {
      console.error('Error initiating OAuth connection:', error);
      throw error;
    }
  }

  /**
   * Handle OAuth callback
   */
  async handleCallback(
    provider: 'github' | 'gitlab',
    code: string,
    state: string,
    workspaceId: string
  ): Promise<OAuthConnection> {
    try {
      const response = await fetch(
        `${this.baseUrl}/oauth/callback/${provider}`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${this.getAuthToken()}`,
          },
          body: JSON.stringify({
            code,
            state,
            workspaceId,
          }),
        }
      );

      if (!response.ok) {
        throw new Error(`Failed to handle OAuth callback: ${response.statusText}`);
      }

      return await response.json();
    } catch (error) {
      console.error('Error handling OAuth callback:', error);
      throw error;
    }
  }

  /**
   * Disconnect OAuth connection
   */
  async disconnect(connectionId: string): Promise<void> {
    try {
      const response = await fetch(
        `${this.baseUrl}/oauth/connections/${connectionId}`,
        {
          method: 'DELETE',
          headers: {
            'Authorization': `Bearer ${this.getAuthToken()}`,
          },
        }
      );

      if (!response.ok) {
        throw new Error(`Failed to disconnect OAuth connection: ${response.statusText}`);
      }
    } catch (error) {
      console.error('Error disconnecting OAuth connection:', error);
      throw error;
    }
  }

  /**
   * Refresh OAuth token
   */
  async refreshToken(connectionId: string): Promise<OAuthConnection> {
    try {
      const response = await fetch(
        `${this.baseUrl}/oauth/refresh/${connectionId}`,
        {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${this.getAuthToken()}`,
          },
        }
      );

      if (!response.ok) {
        throw new Error(`Failed to refresh OAuth token: ${response.statusText}`);
      }

      return await response.json();
    } catch (error) {
      console.error('Error refreshing OAuth token:', error);
      throw error;
    }
  }

  /**
   * Get deployment history
   */
  async getDeploymentHistory(
    workspaceId: string,
    provider?: 'github' | 'gitlab'
  ): Promise<DeploymentHistory[]> {
    try {
      let url = `${this.baseUrl}/oauth/deployments?workspaceId=${workspaceId}`;
      if (provider) {
        url += `&provider=${provider}`;
      }

      const response = await fetch(url, {
        headers: {
          'Authorization': `Bearer ${this.getAuthToken()}`,
        },
      });

      if (!response.ok) {
        throw new Error(`Failed to fetch deployment history: ${response.statusText}`);
      }

      const data = await response.json();
      return data.deployments || [];
    } catch (error) {
      console.error('Error fetching deployment history:', error);
      throw error;
    }
  }

  /**
   * Get OAuth providers
   */
  async getProviders(): Promise<OAuthProvider[]> {
    try {
      const response = await fetch(`${this.baseUrl}/oauth/providers`, {
        headers: {
          'Authorization': `Bearer ${this.getAuthToken()}`,
        },
      });

      if (!response.ok) {
        throw new Error(`Failed to fetch OAuth providers: ${response.statusText}`);
      }

      const data = await response.json();
      return data.providers || [];
    } catch (error) {
      console.error('Error fetching OAuth providers:', error);
      throw error;
    }
  }

  /**
   * Get auth token from localStorage
   */
  private getAuthToken(): string {
    return localStorage.getItem('authToken') || '';
  }
}

export default new OAuthService();
