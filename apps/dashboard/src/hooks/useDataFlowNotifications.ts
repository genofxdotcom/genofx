/**
 * useDataFlowNotifications Hook
 * 
 * Manage DataFlow notifications with real-time updates
 */

import { useEffect, useState, useCallback } from 'react';
import axios from 'axios';
import { getWebSocket } from './useDataFlowWebSocket';

const API_BASE = '/api/dataflow';

interface DataFlowNotification {
  id: string;
  user_id: number;
  type: 'mention' | 'assignment' | 'due_soon' | 'due_overdue' | 'card_update';
  board_id: string;
  card_id: string;
  title: string;
  description: string;
  metadata: Record<string, any>;
  read: boolean;
  created_at: string;
}

interface UseDataFlowNotificationsReturn {
  notifications: DataFlowNotification[];
  unreadCount: number;
  loading: boolean;
  error: string | null;
  fetchNotifications: (limit?: number, offset?: number) => Promise<void>;
  fetchUnreadCount: () => Promise<void>;
  markAsRead: (notificationId: string) => Promise<void>;
  markAllAsRead: () => Promise<void>;
  deleteNotification: (notificationId: string) => Promise<void>;
  deleteReadNotifications: () => Promise<void>;
}

export const useDataFlowNotifications = (): UseDataFlowNotificationsReturn => {
  const [notifications, setNotifications] = useState<DataFlowNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Fetch notifications
  const fetchNotifications = useCallback(async (limit = 20, offset = 0) => {
    try {
      setLoading(true);
      setError(null);
      const response = await axios.get(`${API_BASE}/notifications`, {
        params: { limit, offset }
      });
      setNotifications(response.data.data.notifications);
    } catch (err: any) {
      setError(err.response?.data?.message || 'Failed to fetch notifications');
    } finally {
      setLoading(false);
    }
  }, []);

  // Fetch unread count
  const fetchUnreadCount = useCallback(async () => {
    try {
      const response = await axios.get(`${API_BASE}/notifications/unread/count`);
      setUnreadCount(response.data.data.unread_count);
    } catch (err: any) {
      console.error('Failed to fetch unread count:', err);
    }
  }, []);

  // Mark notification as read
  const markAsRead = useCallback(async (notificationId: string) => {
    try {
      await axios.patch(`${API_BASE}/notifications/${notificationId}/read`);
      setNotifications(prev =>
        prev.map(n => n.id === notificationId ? { ...n, read: true } : n)
      );
      setUnreadCount(prev => Math.max(0, prev - 1));
    } catch (err: any) {
      console.error('Failed to mark notification as read:', err);
    }
  }, []);

  // Mark all as read
  const markAllAsRead = useCallback(async () => {
    try {
      await axios.patch(`${API_BASE}/notifications/read/all`);
      setNotifications(prev =>
        prev.map(n => ({ ...n, read: true }))
      );
      setUnreadCount(0);
    } catch (err: any) {
      console.error('Failed to mark all as read:', err);
    }
  }, []);

  // Delete notification
  const deleteNotification = useCallback(async (notificationId: string) => {
    try {
      await axios.delete(`${API_BASE}/notifications/${notificationId}`);
      setNotifications(prev => prev.filter(n => n.id !== notificationId));
      await fetchUnreadCount();
    } catch (err: any) {
      console.error('Failed to delete notification:', err);
    }
  }, [fetchUnreadCount]);

  // Delete all read notifications
  const deleteReadNotifications = useCallback(async () => {
    try {
      await axios.delete(`${API_BASE}/notifications/cleanup/read`);
      setNotifications(prev => prev.filter(n => !n.read));
    } catch (err: any) {
      console.error('Failed to delete read notifications:', err);
    }
  }, []);

  // Listen for real-time notifications via WebSocket
  useEffect(() => {
    const socket = getWebSocket();
    if (!socket) return;

    const handleNewNotification = (data: any) => {
      console.log('[DataFlow] New notification:', data);
      // Add to beginning of list
      setNotifications(prev => [data.notification, ...prev]);
      setUnreadCount(prev => prev + 1);
    };

    socket.on('dataflow:notificationCreated', handleNewNotification);

    return () => {
      socket.off('dataflow:notificationCreated', handleNewNotification);
    };
  }, []);

  // Initial fetch
  useEffect(() => {
    fetchNotifications();
    fetchUnreadCount();

    // Refetch every 30 seconds
    const interval = setInterval(fetchUnreadCount, 30000);
    return () => clearInterval(interval);
  }, []);

  return {
    notifications,
    unreadCount,
    loading,
    error,
    fetchNotifications,
    fetchUnreadCount,
    markAsRead,
    markAllAsRead,
    deleteNotification,
    deleteReadNotifications
  };
};
