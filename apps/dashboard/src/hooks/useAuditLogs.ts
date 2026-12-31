import { useState, useEffect } from 'react';
import { auditLogService, type AuditLogsResponse, type AuditLogFilters } from '@/services/auditLogService';

interface UseAuditLogsReturn {
  logs: AuditLogsResponse | null;
  loading: boolean;
  error: Error | null;
  filters: AuditLogFilters;
  setFilters: (filters: AuditLogFilters) => void;
  refetch: () => Promise<void>;
}

export const useAuditLogs = (): UseAuditLogsReturn => {
  const [logs, setLogs] = useState<AuditLogsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);
  const [filters, setFilters] = useState<AuditLogFilters>({
    limit: 50,
    offset: 0,
  });

  const fetchLogs = async () => {
    try {
      setLoading(true);
      setError(null);
      const data = await auditLogService.getLogs(filters);
      setLogs(data);
    } catch (err) {
      setError(err instanceof Error ? err : new Error('Failed to fetch audit logs'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchLogs();
  }, [filters]);

  return {
    logs,
    loading,
    error,
    filters,
    setFilters,
    refetch: fetchLogs,
  };
};
