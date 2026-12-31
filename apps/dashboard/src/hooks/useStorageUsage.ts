import { useState, useEffect, useCallback } from 'react';
import CONFIG from '@/config/env';

interface StorageUsageData {
  usedBytes: number;
  quotaBytes: number;
  percentage: number;
  loading: boolean;
  error: string | null;
}

export function useStorageUsage(): StorageUsageData {
  const [usedBytes, setUsedBytes] = useState(0);
  const [quotaBytes, setQuotaBytes] = useState(0);
  const [percentage, setPercentage] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchUsage = useCallback(async () => {
    const token = localStorage.getItem('genofx:token');
    if (!token) {
      setError('Not authenticated');
      setLoading(false);
      return;
    }

    try {
      setError(null);
      const res = await fetch(`${CONFIG.API_BASE}/api/files/usage`, {
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
      });

      if (!res.ok) {
        throw new Error(`Failed to fetch storage usage (${res.status})`);
      }

      const data = await res.json();
      const used = data.usedBytes ?? data.used_bytes ?? 0;
      const quota = data.quotaBytes ?? data.quota_bytes ?? 0;
      const pct = quota > 0 ? Math.round((used / quota) * 100) : 0;

      setUsedBytes(used);
      setQuotaBytes(quota);
      setPercentage(pct);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unknown error');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchUsage();

    const handleFocus = () => {
      fetchUsage();
    };

    window.addEventListener('focus', handleFocus);
    return () => window.removeEventListener('focus', handleFocus);
  }, [fetchUsage]);

  return { usedBytes, quotaBytes, percentage, loading, error };
}
