/**
 * useInstalledApps — fetches the user's installed apps from the backend
 * and splits them into softwares and webapps arrays.
 */
import { useState, useEffect, useCallback } from 'react';
import { useAuthFetch } from '@/hooks/useAuthFetch';

export interface InstalledApp {
  app_type: 'software' | 'webapp';
  app_slug: string;
  name: string;
  icon_url: string;
  category: string;
  description: string;
  installed_at: string;
  last_used_at: string | null;
}

export interface UseInstalledAppsResult {
  softwares: InstalledApp[];
  webapps: InstalledApp[];
  isLoading: boolean;
  error: Error | null;
  refetch: () => void;
}

export function useInstalledApps(): UseInstalledAppsResult {
  const authFetch = useAuthFetch();
  const [softwares, setSoftwares] = useState<InstalledApp[]>([]);
  const [webapps, setWebapps] = useState<InstalledApp[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);

  const fetchInstalledApps = useCallback(async () => {
    try {
      setIsLoading(true);
      setError(null);

      const response = await authFetch('/api/installed-apps');

      if (!response.ok) {
        throw new Error(`Failed to fetch installed apps: ${response.status}`);
      }

      const data = await response.json();
      setSoftwares(data.softwares || []);
      setWebapps(data.webapps || []);
    } catch (err) {
      const errorObj = err instanceof Error ? err : new Error('Failed to fetch installed apps');
      setError(errorObj);
      // Return empty arrays on failure — don't crash the sidebar
      setSoftwares([]);
      setWebapps([]);
    } finally {
      setIsLoading(false);
    }
  }, [authFetch]);

  useEffect(() => {
    fetchInstalledApps();
  }, [fetchInstalledApps]);

  const refetch = useCallback(() => {
    fetchInstalledApps();
  }, [fetchInstalledApps]);

  return { softwares, webapps, isLoading, error, refetch };
}
