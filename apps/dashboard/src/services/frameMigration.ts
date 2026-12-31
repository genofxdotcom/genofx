/**
 * Frame Migration & Sync Utilities
 * Frontend service to fix frame data inconsistencies
 */

const getWorkspaceId = (): string | null => {
    return localStorage.getItem('genofx:current_workspace_id');
};

const getAuthToken = (): string | null => {
    return localStorage.getItem('genofx:token');
};

const fetchWithAuth = async (url: string, options: RequestInit = {}) => {
    const token = getAuthToken();

    const headers: HeadersInit = {
        'Content-Type': 'application/json',
        ...(options.headers || {}),
    };

    if (token) {
        (headers as Record<string, string>)['Authorization'] = `Bearer ${token}`;
    }

    const response = await fetch(url, {
        ...options,
        headers,

    });

    if (!response.ok) {
        const error = await response.json().catch(() => ({}));
        throw new Error(error.error || `HTTP ${response.status}`);
    }

    return response.json();
};

/**
 * Migrate all frames in workspace to new schema
 */
export const migrateFrames = async (): Promise<{
    success: boolean;
    migrated: number;
    unchanged: number;
    errors: number;
}> => {
    const workspaceId = getWorkspaceId();
    if (!workspaceId) throw new Error('No workspace selected');

    const url = `/api/ws/${workspaceId}/frames/migrate`;
    return fetchWithAuth(url, { method: 'POST' });
};

/**
 * Check for corrupted frames (diagnostic only)
 */
export const checkFrameHealth = async (): Promise<{
    success: boolean;
    deleted: number;
}> => {
    const workspaceId = getWorkspaceId();
    if (!workspaceId) throw new Error('No workspace selected');

    const url = `/api/ws/${workspaceId}/frames/cleanup`;
    return fetchWithAuth(url, { method: 'POST' });
};

/**
 * Force refresh frames from database
 */
export const refreshFrames = async (): Promise<{
    success: boolean;
    count: number;
    frames: any[];
}> => {
    const workspaceId = getWorkspaceId();
    if (!workspaceId) throw new Error('No workspace selected');

    const url = `/api/ws/${workspaceId}/frames/refresh`;
    return fetchWithAuth(url, { method: 'POST' });
};


