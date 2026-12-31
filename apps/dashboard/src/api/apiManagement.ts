import { toast } from "sonner";

const API_BASE = "/api/api-management";

const getHeaders = () => {
    const token = localStorage.getItem("genofx:token");
    return {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${token}`
    };
};

const getWorkspaceId = () => localStorage.getItem("genofx:current_workspace_id");

interface APIKeyPermissions {
    tables: string | string[];
    operations: string[];
    rate_limit: number;
}

export interface APIKey {
    id: string;
    name: string;
    prefix: string;
    key?: string; // Only present when first created
    permissions: APIKeyPermissions;
    status: string;
    created_at: string;
    last_used_at: string | null;
    usage_count: number;
    expires_at: string | null;
}

export interface CreateKeyData {
    name: string;
    permissions?: Partial<APIKeyPermissions>;
    expiresIn?: number | null;
    workspaceId?: string;
}

/**
 * List all API keys for the current workspace
 */
export const listKeys = async (): Promise<APIKey[]> => {
    const wsId = getWorkspaceId();
    if (!wsId) throw new Error("No workspace selected");

    const res = await fetch(`${API_BASE}/keys?workspaceId=${wsId}`, { headers: getHeaders() });
    if (!res.ok) throw new Error("Failed to fetch API keys");
    const data = await res.json();
    return data.keys || [];
};

/**
 * Create a new API key for the current workspace
 */
export const createKey = async (keyData: CreateKeyData): Promise<APIKey> => {
    const wsId = getWorkspaceId();
    if (!wsId) throw new Error("No workspace selected");

    const res = await fetch(`${API_BASE}/keys`, {
        method: "POST",
        headers: getHeaders(),
        body: JSON.stringify({ ...keyData, workspaceId: wsId })
    });
    if (!res.ok) throw new Error("Failed to create API key");
    return res.json();
};

/**
 * Revoke an API key
 */
export const revokeKey = async (keyId: string): Promise<void> => {
    const res = await fetch(`${API_BASE}/keys/${keyId}`, {
        method: "DELETE",
        headers: getHeaders()
    });
    if (!res.ok) throw new Error("Failed to revoke API key");
};

/**
 * Update API key permissions
 */
const updateKey = async (keyId: string, updates: Partial<CreateKeyData>): Promise<APIKey> => {
    const res = await fetch(`${API_BASE}/keys/${keyId}`, {
        method: "PATCH",
        headers: getHeaders(),
        body: JSON.stringify(updates)
    });
    if (!res.ok) throw new Error("Failed to update API key");
    return res.json();
};
