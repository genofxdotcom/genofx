import { useState, useEffect } from 'react';
import { planService, type WorkspacePlan } from '@/services/planService';

interface UseWorkspacePlanReturn {
  plan: WorkspacePlan | null;
  loading: boolean;
  error: Error | null;
  refetch: () => Promise<void>;
}

export const useWorkspacePlan = (): UseWorkspacePlanReturn => {
  const [plan, setPlan] = useState<WorkspacePlan | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);

  const fetchPlan = async () => {
    try {
      setLoading(true);
      setError(null);
      const data = await planService.getPlan();
      setPlan(data);
    } catch (err) {
      setError(err instanceof Error ? err : new Error('Failed to fetch plan'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchPlan();
  }, []);

  return {
    plan,
    loading,
    error,
    refetch: fetchPlan,
  };
};
