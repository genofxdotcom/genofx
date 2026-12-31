/**
 * Cloud OS API Client
 * Handles all Cloud OS session management operations with the backend
 */

import CONFIG from '@/config/env';

/**
 * Session status type
 */
export type SessionStatus = 'idle' | 'running' | 'stopped' | 'error';

/**
 * Session response from API
 */
export interface Session {
  id: string;
  userId: string;
  workspaceId: string;
  containerId?: string;
  status: SessionStatus;
  startTime: string;
  lastActivity?: string;
  endTime?: string;
  sessionDurationMs?: number;
  ramTier: string;
  createdAt: string;
  updatedAt: string;
}

/**
 * Session status response
 */
export interface SessionStatusResponse {
  sessionId: string;
  status: SessionStatus;
  duration: number;
  lastActivity: string;
  containerStatus?: string;
}

/**
 * Start session response
 */
export interface StartSessionResponse {
  sessionId: string;
  status: SessionStatus;
  containerId?: string;
  connectionInfo?: {
    host: string;
    port: number;
    protocol: string;
  };
}

/**
 * Error response from API
 */
interface ApiError {
  code: string;
  message: string;
  details?: Record<string, unknown>;
}

/**
 * Get auth headers with JWT token.
 * Always includes Authorization: Bearer <token> when a token exists.
 * Falls back to accessToken if primary token is unavailable.
 */
function getAuthHeaders(): HeadersInit {
  const token = localStorage.getItem('genofx:token');
  const accessToken = localStorage.getItem('genofx:accessToken');
  const sessionId = localStorage.getItem('genofx:sessionId');

  // Use primary token, fall back to accessToken for Bearer header
  const bearerToken = token || accessToken;

  return {
    'Content-Type': 'application/json',
    ...(bearerToken ? { 'Authorization': `Bearer ${bearerToken}` } : {}),
    ...(accessToken ? { 'x-access-token': accessToken } : {}),
    ...(sessionId ? { 'x-session-id': sessionId } : {}),
  };
}

/**
 * Export getAuthHeaders so cosmosApi and other modules can reuse the same auth logic.
 */
export { getAuthHeaders };

/**
 * Get the current workspace ID from localStorage
 */
function getWorkspaceId(): string {
  const stored = localStorage.getItem('genofx:current_workspace_id');
  if (stored) return stored;
  return 'default';
}

/**
 * Build API URL with proper base
 */
function buildUrl(path: string): string {
  const isDev = CONFIG.IS_DEV;
  if (path.startsWith('http')) {
    return path;
  }
  if (isDev && path.startsWith('/api')) {
    return path;
  }
  return `${CONFIG.API_BASE}${path}`;
}

/**
 * Handle API errors with proper logging
 */
function handleError(error: unknown, context: string): never {
  console.error(`[osApi] ${context}:`, error);
  
  if (error instanceof Error) {
    throw new Error(`${context}: ${error.message}`);
  }
  
  throw new Error(`${context}: Unknown error occurred`);
}

/**
 * Start a new Cloud OS session
 * 
 * @param workspaceId - The workspace ID to start session in
 * @returns Promise resolving to session start response
 * @throws Error if session creation fails
 * 
 * @example
 * ```typescript
 * const response = await startSession('workspace-123');
 * console.log(response.sessionId); // 'session-456'
 * ```
 */
export async function startSession(workspaceId: string): Promise<StartSessionResponse> {
  try {
    const wsId = workspaceId || getWorkspaceId();
    const url = buildUrl(`/api/os/session/start`);

    const response = await fetch(url, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({ workspaceId: wsId }),
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      console.error('[osApi] startSession failed:', {
        status: response.status,
        error: errorData,
      });
      throw new Error(
        errorData?.message || `Failed to start session (${response.status})`
      );
    }

    const data = await response.json();
    console.info('[osApi] Session started:', { sessionId: data.sessionId });
    return data;
  } catch (error) {
    handleError(error, 'startSession');
  }
}

/**
 * Stop an active Cloud OS session
 * 
 * @param sessionId - The session ID to stop
 * @returns Promise resolving when session is stopped
 * @throws Error if session stop fails
 * 
 * @example
 * ```typescript
 * await stopSession('session-123');
 * console.log('Session stopped');
 * ```
 */
export async function stopSession(sessionId: string): Promise<void> {
  try {
    if (!sessionId) {
      throw new Error('sessionId is required');
    }

    const url = buildUrl(`/api/os/session/stop`);

    const response = await fetch(url, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({ sessionId }),
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      console.error('[osApi] stopSession failed:', {
        status: response.status,
        error: errorData,
      });
      throw new Error(
        errorData?.message || `Failed to stop session (${response.status})`
      );
    }

    console.info('[osApi] Session stopped:', { sessionId });
  } catch (error) {
    handleError(error, 'stopSession');
  }
}

/**
 * Get the current status of a Cloud OS session
 * 
 * @param sessionId - The session ID to check
 * @returns Promise resolving to session status
 * @throws Error if status check fails
 * 
 * @example
 * ```typescript
 * const status = await getSessionStatus('session-123');
 * console.log(status.status); // 'running'
 * console.log(status.duration); // 3600000 (1 hour in ms)
 * ```
 */
export async function getSessionStatus(
  sessionId: string
): Promise<SessionStatusResponse> {
  try {
    if (!sessionId) {
      throw new Error('sessionId is required');
    }

    const url = buildUrl(`/api/os/session/status/${sessionId}`);

    const response = await fetch(url, {
      headers: getAuthHeaders(),
    });

    if (!response.ok) {
      if (response.status === 404) {
        console.warn('[osApi] Session not found:', { sessionId });
        throw new Error('Session not found');
      }
      const errorData = await response.json().catch(() => ({}));
      console.error('[osApi] getSessionStatus failed:', {
        status: response.status,
        error: errorData,
      });
      throw new Error(
        errorData?.message || `Failed to get session status (${response.status})`
      );
    }

    const data = await response.json();
    console.debug('[osApi] Session status retrieved:', { sessionId, status: data.status });
    return data;
  } catch (error) {
    handleError(error, 'getSessionStatus');
  }
}

/**
 * List all Cloud OS sessions for a workspace
 * 
 * @param workspaceId - The workspace ID to list sessions for
 * @returns Promise resolving to array of sessions
 * @throws Error if listing fails
 * 
 * @example
 * ```typescript
 * const sessions = await listSessions('workspace-123');
 * console.log(sessions.length); // 2
 * console.log(sessions[0].status); // 'running'
 * ```
 */
export async function listSessions(workspaceId: string): Promise<Session[]> {
  try {
    const wsId = workspaceId || getWorkspaceId();
    const url = buildUrl(`/api/os/sessions?workspaceId=${encodeURIComponent(wsId)}`);

    const response = await fetch(url, {
      headers: getAuthHeaders(),
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      console.error('[osApi] listSessions failed:', {
        status: response.status,
        error: errorData,
      });
      throw new Error(
        errorData?.message || `Failed to list sessions (${response.status})`
      );
    }

    const data = await response.json();
    console.debug('[osApi] Sessions listed:', { count: data.sessions?.length || 0 });
    return data.sessions || [];
  } catch (error) {
    handleError(error, 'listSessions');
  }
}
