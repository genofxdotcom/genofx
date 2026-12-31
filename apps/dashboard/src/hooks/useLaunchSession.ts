/**
 * useLaunchSession — manages software session launch, stop, and active session tracking.
 *
 * Provides:
 * - launch(slug): calls POST /api/software/launch
 * - stop(sessionId): calls POST /api/software/stop
 * - activeSessions: polled from GET /api/software/sessions
 * - isLaunching, launchError: loading/error state
 *
 * Handles 429 (session limit reached) specifically.
 */
import { useState, useEffect, useCallback, useRef } from 'react';
import { useAuthFetch } from '@/hooks/useAuthFetch';

export interface ActiveSession {
  id: string;
  softwareSlug: string;
  status: 'launching' | 'running' | 'stopped';
  startedAt: string;
  streamUrl?: string;
}

export interface LaunchSessionResult {
  sessionId: string;
  streamUrl: string;
  taskArn: string;
}

export interface SessionLimitError {
  error: string;
  limit: number;
  active: number;
}

export interface UseLaunchSessionReturn {
  launch: (softwareSlug: string) => Promise<LaunchSessionResult | null>;
  stop: (sessionId: string) => Promise<boolean>;
  activeSessions: ActiveSession[];
  isLaunching: boolean;
  launchError: string | null;
}

const POLL_INTERVAL_MS = 10_000; // Poll every 10 seconds

export function useLaunchSession(): UseLaunchSessionReturn {
  const authFetch = useAuthFetch();
  const [activeSessions, setActiveSessions] = useState<ActiveSession[]>([]);
  const [isLaunching, setIsLaunching] = useState(false);
  const [launchError, setLaunchError] = useState<string | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const mountedRef = useRef(true);

  // Fetch active sessions from backend
  const fetchSessions = useCallback(async () => {
    try {
      const res = await authFetch('/api/software/sessions');
      if (!res.ok || !mountedRef.current) return;
      const data = await res.json();
      const sessions: ActiveSession[] = (data.sessions || [])
        .filter((s: any) => s.status === 'launching' || s.status === 'running')
        .map((s: any) => ({
          id: s.id,
          softwareSlug: s.software_slug || s.softwareSlug,
          status: s.status,
          startedAt: s.started_at || s.startedAt || s.created_at,
          streamUrl: s.stream_url || s.streamUrl || undefined,
        }));
      if (mountedRef.current) {
        setActiveSessions(sessions);
      }
    } catch {
      // Silently fail — don't crash the UI
    }
  }, [authFetch]);

  // Poll active sessions
  useEffect(() => {
    mountedRef.current = true;
    fetchSessions();

    pollRef.current = setInterval(fetchSessions, POLL_INTERVAL_MS);

    return () => {
      mountedRef.current = false;
      if (pollRef.current) {
        clearInterval(pollRef.current);
        pollRef.current = null;
      }
    };
  }, [fetchSessions]);

  // Launch a software session
  const launch = useCallback(async (softwareSlug: string): Promise<LaunchSessionResult | null> => {
    setIsLaunching(true);
    setLaunchError(null);

    try {
      const res = await authFetch('/api/software/launch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ softwareSlug }),
      });

      const data = await res.json().catch(() => ({}));

      if (res.status === 429) {
        // Session limit reached
        const limitErr = data as SessionLimitError;
        const errMsg = limitErr.error || `Session limit reached (${limitErr.active || '?'}/${limitErr.limit || '?'})`;
        setLaunchError(errMsg);
        return null;
      }

      if (!res.ok) {
        const errMsg = data.error || `Launch failed (${res.status})`;
        setLaunchError(errMsg);
        return null;
      }

      // Success — refresh sessions list
      await fetchSessions();

      return {
        sessionId: data.sessionId,
        streamUrl: data.streamUrl,
        taskArn: data.taskArn,
      };
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Failed to launch session';
      setLaunchError(errMsg);
      return null;
    } finally {
      if (mountedRef.current) {
        setIsLaunching(false);
      }
    }
  }, [authFetch, fetchSessions]);

  // Stop a running session
  const stop = useCallback(async (sessionId: string): Promise<boolean> => {
    try {
      const res = await authFetch('/api/software/stop', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId }),
      });

      if (!res.ok) return false;

      // Refresh sessions list
      await fetchSessions();
      return true;
    } catch {
      return false;
    }
  }, [authFetch, fetchSessions]);

  return {
    launch,
    stop,
    activeSessions,
    isLaunching,
    launchError,
  };
}
