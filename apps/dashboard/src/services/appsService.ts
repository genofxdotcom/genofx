/**
 * Apps Service
 * Handles app management operations
 */

export interface App {
  id: string;
  name: string;
  description: string;
  status: 'draft' | 'submitted' | 'published';
  requiredConnectors: string[];
  requiredScopes: string[];
  installationCount: number;
  lastUpdated: string;
  icon?: string;
  version?: string;
  rating?: number;
  reviewCount?: number;
}

interface AppListResponse {
  apps: App[];
  total: number;
  limit: number;
  offset: number;
  hasMore: boolean;
}

interface CreateAppRequest {
  name: string;
  description: string;
  requiredConnectors?: string[];
  requiredScopes?: string[];
  icon?: string;
}

interface UpdateAppRequest {
  name?: string;
  description?: string;
  requiredConnectors?: string[];
  requiredScopes?: string[];
  icon?: string;
  status?: 'draft' | 'submitted' | 'published';
}

class AppsService {
  private baseUrl = (import.meta as any).env?.VITE_API_BASE || 'https://api.genofx.com/api';

  /**
   * Get apps for workspace
   */
  async getApps(
    workspaceId: string,
    options?: {
      search?: string;
      status?: string;
      limit?: number;
      offset?: number;
    }
  ): Promise<AppListResponse> {
    try {
      const params = new URLSearchParams({
        workspaceId,
        ...(options?.search && { search: options.search }),
        ...(options?.status && { status: options.status }),
        limit: String(options?.limit || 20),
        offset: String(options?.offset || 0),
      });

      const response = await fetch(`${this.baseUrl}/apps?${params}`, {
        headers: {
          'Authorization': `Bearer ${this.getAuthToken()}`,
        },
      });

      if (!response.ok) {
        throw new Error(`Failed to fetch apps: ${response.statusText}`);
      }

      return await response.json();
    } catch (error) {
      console.error('Error fetching apps:', error);
      throw error;
    }
  }

  /**
   * Get app by ID
   */
  async getApp(appId: string): Promise<App> {
    try {
      const response = await fetch(`${this.baseUrl}/apps/${appId}`, {
        headers: {
          'Authorization': `Bearer ${this.getAuthToken()}`,
        },
      });

      if (!response.ok) {
        throw new Error(`Failed to fetch app: ${response.statusText}`);
      }

      return await response.json();
    } catch (error) {
      console.error('Error fetching app:', error);
      throw error;
    }
  }

  /**
   * Create new app
   */
  async createApp(workspaceId: string, data: CreateAppRequest): Promise<App> {
    try {
      const response = await fetch(`${this.baseUrl}/apps?workspaceId=${workspaceId}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${this.getAuthToken()}`,
        },
        body: JSON.stringify(data),
      });

      if (!response.ok) {
        throw new Error(`Failed to create app: ${response.statusText}`);
      }

      return await response.json();
    } catch (error) {
      console.error('Error creating app:', error);
      throw error;
    }
  }

  /**
   * Update app
   */
  async updateApp(appId: string, data: UpdateAppRequest): Promise<App> {
    try {
      const response = await fetch(`${this.baseUrl}/apps/${appId}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${this.getAuthToken()}`,
        },
        body: JSON.stringify(data),
      });

      if (!response.ok) {
        throw new Error(`Failed to update app: ${response.statusText}`);
      }

      return await response.json();
    } catch (error) {
      console.error('Error updating app:', error);
      throw error;
    }
  }

  /**
   * Delete app
   */
  async deleteApp(appId: string): Promise<void> {
    try {
      const response = await fetch(`${this.baseUrl}/apps/${appId}`, {
        method: 'DELETE',
        headers: {
          'Authorization': `Bearer ${this.getAuthToken()}`,
        },
      });

      if (!response.ok) {
        throw new Error(`Failed to delete app: ${response.statusText}`);
      }
    } catch (error) {
      console.error('Error deleting app:', error);
      throw error;
    }
  }

  /**
   * Get app statistics
   */
  async getAppStats(appId: string): Promise<{
    installationCount: number;
    activeUsers: number;
    rating: number;
    reviewCount: number;
    lastUpdated: string;
  }> {
    try {
      const response = await fetch(`${this.baseUrl}/apps/${appId}/stats`, {
        headers: {
          'Authorization': `Bearer ${this.getAuthToken()}`,
        },
      });

      if (!response.ok) {
        throw new Error(`Failed to fetch app stats: ${response.statusText}`);
      }

      return await response.json();
    } catch (error) {
      console.error('Error fetching app stats:', error);
      throw error;
    }
  }

  /**
   * Get app installation history
   */
  async getInstallationHistory(
    appId: string,
    options?: {
      limit?: number;
      offset?: number;
    }
  ): Promise<{
    installations: Array<{
      id: string;
      workspaceId: string;
      installedAt: string;
      status: 'active' | 'inactive';
    }>;
    total: number;
  }> {
    try {
      const params = new URLSearchParams({
        limit: String(options?.limit || 20),
        offset: String(options?.offset || 0),
      });

      const response = await fetch(
        `${this.baseUrl}/apps/${appId}/installations?${params}`,
        {
          headers: {
            'Authorization': `Bearer ${this.getAuthToken()}`,
          },
        }
      );

      if (!response.ok) {
        throw new Error(`Failed to fetch installation history: ${response.statusText}`);
      }

      return await response.json();
    } catch (error) {
      console.error('Error fetching installation history:', error);
      throw error;
    }
  }

  /**
   * Publish app
   */
  async publishApp(appId: string): Promise<App> {
    try {
      const response = await fetch(`${this.baseUrl}/apps/${appId}/publish`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${this.getAuthToken()}`,
        },
      });

      if (!response.ok) {
        throw new Error(`Failed to publish app: ${response.statusText}`);
      }

      return await response.json();
    } catch (error) {
      console.error('Error publishing app:', error);
      throw error;
    }
  }

  /**
   * Unpublish app
   */
  async unpublishApp(appId: string): Promise<App> {
    try {
      const response = await fetch(`${this.baseUrl}/apps/${appId}/unpublish`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${this.getAuthToken()}`,
        },
      });

      if (!response.ok) {
        throw new Error(`Failed to unpublish app: ${response.statusText}`);
      }

      return await response.json();
    } catch (error) {
      console.error('Error unpublishing app:', error);
      throw error;
    }
  }

  /**
   * Submit app for review
   */
  async submitForReview(appId: string): Promise<App> {
    try {
      const response = await fetch(`${this.baseUrl}/apps/${appId}/submit`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${this.getAuthToken()}`,
        },
      });

      if (!response.ok) {
        throw new Error(`Failed to submit app for review: ${response.statusText}`);
      }

      return await response.json();
    } catch (error) {
      console.error('Error submitting app for review:', error);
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

export default new AppsService();
