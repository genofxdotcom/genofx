/**
 * Connector Service
 * Handles connector management operations
 */

export interface Connector {
  id: string;
  name: string;
  description: string;
  category: string;
  type: 'source' | 'destination' | 'transform';
  status: 'connected' | 'error' | 'not_configured';
  icon?: string;
  lastTested?: string;
  errorMessage?: string;
  authMethod?: string;
  requiredFields?: string[];
}

interface ConnectorListResponse {
  connectors: Connector[];
  total: number;
  limit: number;
  offset: number;
  hasMore: boolean;
}

interface ConnectorCredential {
  id: string;
  connectorId: string;
  name: string;
  status: 'active' | 'error' | 'expired';
  lastTestedAt?: string;
  lastTestedStatus?: string;
}

interface TestConnectionRequest {
  use_test_data?: boolean;
}

interface TestConnectionResponse {
  success: boolean;
  message: string;
  sample_data?: any;
}

class ConnectorService {
  private baseUrl = (import.meta as any).env?.VITE_API_BASE || 'https://api.genofx.com/api';

  /**
   * Get connectors for workspace
   */
  async getConnectors(
    workspaceId: string,
    options?: {
      search?: string;
      category?: string;
      type?: string;
      status?: string;
      limit?: number;
      offset?: number;
    }
  ): Promise<ConnectorListResponse> {
    try {
      const params = new URLSearchParams({
        workspaceId,
        ...(options?.search && { search: options.search }),
        ...(options?.category && { category: options.category }),
        ...(options?.type && { type: options.type }),
        ...(options?.status && { status: options.status }),
        limit: String(options?.limit || 20),
        offset: String(options?.offset || 0),
      });

      const response = await fetch(`${this.baseUrl}/connectors?${params}`, {
        headers: {
          'Authorization': `Bearer ${this.getAuthToken()}`,
        },
      });

      if (!response.ok) {
        throw new Error(`Failed to fetch connectors: ${response.statusText}`);
      }

      return await response.json();
    } catch (error) {
      console.error('Error fetching connectors:', error);
      throw error;
    }
  }

  /**
   * Get connector by ID
   */
  async getConnector(connectorId: string): Promise<Connector> {
    try {
      const response = await fetch(`${this.baseUrl}/connectors/${connectorId}`, {
        headers: {
          'Authorization': `Bearer ${this.getAuthToken()}`,
        },
      });

      if (!response.ok) {
        throw new Error(`Failed to fetch connector: ${response.statusText}`);
      }

      return await response.json();
    } catch (error) {
      console.error('Error fetching connector:', error);
      throw error;
    }
  }

  /**
   * Get connector credentials
   */
  async getConnectorCredentials(
    workspaceId: string,
    options?: {
      connectorId?: string;
      status?: string;
      limit?: number;
      offset?: number;
    }
  ): Promise<{
    credentials: ConnectorCredential[];
    total: number;
    limit: number;
    offset: number;
  }> {
    try {
      const params = new URLSearchParams({
        workspaceId,
        ...(options?.connectorId && { connectorId: options.connectorId }),
        ...(options?.status && { status: options.status }),
        limit: String(options?.limit || 20),
        offset: String(options?.offset || 0),
      });

      const response = await fetch(`${this.baseUrl}/connectors/credentials?${params}`, {
        headers: {
          'Authorization': `Bearer ${this.getAuthToken()}`,
        },
      });

      if (!response.ok) {
        throw new Error(`Failed to fetch credentials: ${response.statusText}`);
      }

      return await response.json();
    } catch (error) {
      console.error('Error fetching credentials:', error);
      throw error;
    }
  }

  /**
   * Create connector credential
   */
  async createConnectorCredential(
    workspaceId: string,
    data: {
      connectorId: string;
      name: string;
      credentials: Record<string, any>;
      authMethod?: string;
    }
  ): Promise<ConnectorCredential> {
    try {
      const response = await fetch(`${this.baseUrl}/connectors/credentials?workspaceId=${workspaceId}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${this.getAuthToken()}`,
        },
        body: JSON.stringify(data),
      });

      if (!response.ok) {
        throw new Error(`Failed to create credential: ${response.statusText}`);
      }

      return await response.json();
    } catch (error) {
      console.error('Error creating credential:', error);
      throw error;
    }
  }

  /**
   * Update connector credential
   */
  async updateConnectorCredential(
    credentialId: string,
    data: {
      name?: string;
      credentials?: Record<string, any>;
      authMethod?: string;
    }
  ): Promise<ConnectorCredential> {
    try {
      const response = await fetch(`${this.baseUrl}/connectors/credentials/${credentialId}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${this.getAuthToken()}`,
        },
        body: JSON.stringify(data),
      });

      if (!response.ok) {
        throw new Error(`Failed to update credential: ${response.statusText}`);
      }

      return await response.json();
    } catch (error) {
      console.error('Error updating credential:', error);
      throw error;
    }
  }

  /**
   * Delete connector credential
   */
  async deleteConnectorCredential(credentialId: string): Promise<void> {
    try {
      const response = await fetch(`${this.baseUrl}/connectors/credentials/${credentialId}`, {
        method: 'DELETE',
        headers: {
          'Authorization': `Bearer ${this.getAuthToken()}`,
        },
      });

      if (!response.ok) {
        throw new Error(`Failed to delete credential: ${response.statusText}`);
      }
    } catch (error) {
      console.error('Error deleting credential:', error);
      throw error;
    }
  }

  /**
   * Test connector connection
   */
  async testConnection(
    connectorId: string,
    request?: TestConnectionRequest
  ): Promise<TestConnectionResponse> {
    try {
      const response = await fetch(`${this.baseUrl}/connectors/${connectorId}/test`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${this.getAuthToken()}`,
        },
        body: JSON.stringify(request || { use_test_data: true }),
      });

      if (!response.ok) {
        throw new Error(`Failed to test connection: ${response.statusText}`);
      }

      return await response.json();
    } catch (error) {
      console.error('Error testing connection:', error);
      throw error;
    }
  }

  /**
   * Get connector health status
   */
  async getConnectorHealth(connectorId: string): Promise<{
    status: 'connected' | 'error' | 'not_configured';
    lastTestedAt?: string;
    lastTestedStatus?: string;
    errorMessage?: string;
  }> {
    try {
      const response = await fetch(`${this.baseUrl}/connectors/${connectorId}/health`, {
        headers: {
          'Authorization': `Bearer ${this.getAuthToken()}`,
        },
      });

      if (!response.ok) {
        throw new Error(`Failed to fetch health status: ${response.statusText}`);
      }

      return await response.json();
    } catch (error) {
      console.error('Error fetching health status:', error);
      throw error;
    }
  }

  /**
   * Get available connector categories
   */
  async getCategories(): Promise<string[]> {
    try {
      const response = await fetch(`${this.baseUrl}/connectors/categories`, {
        headers: {
          'Authorization': `Bearer ${this.getAuthToken()}`,
        },
      });

      if (!response.ok) {
        throw new Error(`Failed to fetch categories: ${response.statusText}`);
      }

      const data = await response.json();
      return data.categories || [];
    } catch (error) {
      console.error('Error fetching categories:', error);
      return [];
    }
  }

  /**
   * Get available connector types
   */
  async getTypes(): Promise<string[]> {
    try {
      const response = await fetch(`${this.baseUrl}/connectors/types`, {
        headers: {
          'Authorization': `Bearer ${this.getAuthToken()}`,
        },
      });

      if (!response.ok) {
        throw new Error(`Failed to fetch types: ${response.statusText}`);
      }

      const data = await response.json();
      return data.types || [];
    } catch (error) {
      console.error('Error fetching types:', error);
      return [];
    }
  }

  /**
   * Get auth token from localStorage
   */
  private getAuthToken(): string {
    return localStorage.getItem('authToken') || '';
  }
}

export default new ConnectorService();
