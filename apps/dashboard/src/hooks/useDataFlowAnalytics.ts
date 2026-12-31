/**
 * DataFlow Analytics Hook
 *
 * Fetches and manages analytics for a board.
 */

import { useEffect, useState, useCallback } from 'react';
import axios from 'axios';

const API_BASE = '/api/dataflow';

export interface DataFlowAnalytics {
  board_id: string;
  period: { days: number };
  summary: {
    total_cards: number;
    completed_cards: number;
    open_cards: number;
  };
  cards_by_column: Array<{ column_id: string; name: string; position: number; count: number }>;
  cards_by_priority: Array<{ priority: string; count: number }>;
  throughput_by_day: Array<{ day: string; count: number }>;
  created_by_day: Array<{ day: string; count: number }>;
  avg_cycle_time_days: number;
  avg_lead_time_days: number;
}

export const useDataFlowAnalytics = (boardId?: string, days = 30) => {
  const [analytics, setAnalytics] = useState<DataFlowAnalytics | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchAnalytics = useCallback(async () => {
    if (!boardId) return;

    try {
      setLoading(true);
      setError(null);
      const response = await axios.get(`${API_BASE}/boards/${boardId}/analytics`, {
        params: { days }
      });
      setAnalytics(response.data.data);
    } catch (err: any) {
      setError(err.response?.data?.message || 'Failed to fetch analytics');
    } finally {
      setLoading(false);
    }
  }, [boardId, days]);

  useEffect(() => {
    fetchAnalytics();
  }, [fetchAnalytics]);

  return { analytics, loading, error, refresh: fetchAnalytics };
};
