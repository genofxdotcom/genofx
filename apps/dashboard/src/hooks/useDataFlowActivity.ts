/**
 * DataFlow Activity Hook
 *
 * Fetches and manages board activity log.
 */

import { useEffect, useState, useCallback } from 'react';
import axios from 'axios';

const API_BASE = '/api/dataflow';

export interface DataFlowActivityEntry {
  id: string;
  action: string;
  actor_id: number;
  actor_username?: string;
  actor_avatar?: string;
  target_id?: string | null;
  created_at: string;
  ip_address?: string | null;
  user_agent?: string | null;
}

export const useDataFlowActivity = (boardId?: string, limit = 50) => {
  const [activity, setActivity] = useState<DataFlowActivityEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchActivity = useCallback(async () => {
    if (!boardId) return;
    try {
      setLoading(true);
      setError(null);
      const response = await axios.get(`${API_BASE}/boards/${boardId}/activity`, {
        params: { limit }
      });
      setActivity(response.data.data || []);
    } catch (err: any) {
      setError(err.response?.data?.message || 'Failed to fetch activity');
    } finally {
      setLoading(false);
    }
  }, [boardId, limit]);

  useEffect(() => {
    fetchActivity();
  }, [fetchActivity]);

  return { activity, loading, error, refresh: fetchActivity };
};
