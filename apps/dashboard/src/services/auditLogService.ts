interface AuditLogEntry {
  id: string;
  timestamp: string;
  userId: string;
  userName: string;
  action: 'create' | 'update' | 'delete' | 'revoke' | 'test';
  resource: 'api_key' | 'cli_token' | 'integration' | 'webhook';
  resourceId: string;
  resourceName: string;
  details: Record<string, any>;
  ipAddress: string;
  status: 'success' | 'failure';
  errorMessage?: string;
  cuConsumed: number;
}

export interface AuditLogsResponse {
  logs: AuditLogEntry[];
  total: number;
  limit: number;
  offset: number;
}

export interface AuditLogFilters {
  action?: string;
  resource?: string;
  startDate?: string;
  endDate?: string;
  limit?: number;
  offset?: number;
}

class AuditLogService {
  async getLogs(filters?: AuditLogFilters): Promise<AuditLogsResponse> {
    try {
      const params = new URLSearchParams();
      if (filters?.action) params.append('action', filters.action);
      if (filters?.resource) params.append('resource', filters.resource);
      if (filters?.startDate) params.append('startDate', filters.startDate);
      if (filters?.endDate) params.append('endDate', filters.endDate);
      if (filters?.limit) params.append('limit', filters.limit.toString());
      if (filters?.offset) params.append('offset', filters.offset.toString());

      const queryString = params.toString();
      const url = `/api/workspaces/audit-logs${queryString ? `?${queryString}` : ''}`;
      const response = await fetch(url, {
        method: 'GET',
        headers: {
          'Content-Type': 'application/json',
        },
      });
      if (!response.ok) throw new Error('Failed to fetch audit logs');
      return response.json();
    } catch (error) {
      console.error('Failed to get audit logs:', error);
      throw error;
    }
  }

  async logAction(data: Omit<AuditLogEntry, 'id' | 'timestamp'>): Promise<AuditLogEntry> {
    try {
      const response = await fetch('/api/workspaces/audit-logs', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(data),
      });
      if (!response.ok) throw new Error('Failed to log action');
      return response.json();
    } catch (error) {
      console.error('Failed to log action:', error);
      throw error;
    }
  }

  formatTimestamp(timestamp: string): string {
    return new Date(timestamp).toLocaleString();
  }

  getActionLabel(action: string): string {
    const labels: Record<string, string> = {
      create: 'Created',
      update: 'Updated',
      delete: 'Deleted',
      revoke: 'Revoked',
      test: 'Tested',
    };
    return labels[action] || action;
  }

  getResourceLabel(resource: string): string {
    const labels: Record<string, string> = {
      api_key: 'API Key',
      cli_token: 'CLI Token',
      integration: 'Integration',
      webhook: 'Webhook',
    };
    return labels[resource] || resource;
  }
}

export const auditLogService = new AuditLogService();
