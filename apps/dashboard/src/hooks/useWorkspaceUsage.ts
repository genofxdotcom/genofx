import { useState, useEffect } from 'react';
import { usageService, type WorkspaceUsage } from '@/services/usageService';

interface UseWorkspaceUsageReturn {
  usage: WorkspaceUsage | null;
  loading: boolean;
  error: Error | null;
  refetch: () => Promise<void>;
}

export const useWorkspaceUsage = (): UseWorkspaceUsageReturn => {
  const [usage, setUsage] = useState<WorkspaceUsage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);

  const fetchUsage = async () => {
    try {
      setLoading(true);
      setError(null);
      const data = await usageService.getUsage();
      setUsage(data);
    } catch (err) {
      setError(err instanceof Error ? err : new Error('Failed to fetch usage'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchUsage();
    // Refresh usage every 30 seconds
    const interval = setInterval(fetchUsage, 30000);
    return () => clearInterval(interval);
  }, []);

  return {
    usage,
    loading,
    error,
    refetch: fetchUsage,
  };
};
