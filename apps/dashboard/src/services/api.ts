import CONFIG from "@/config/env";

const apiBase = CONFIG.API_BASE;

interface RequestConfig {
    method?: string;
    headers?: Record<string, string>;
    body?: string;
    params?: Record<string, any>;
}

const getAuthHeaders = (): Record<string, string> => {
    const token = localStorage.getItem("genofx:token") || localStorage.getItem("token");
    const accessToken = localStorage.getItem("genofx:accessToken");
    const sessionId = localStorage.getItem("genofx:sessionId");

    console.log("[API] Auth Helper - Token:", token ? `Found (${token.substring(0, 10)}...)` : "MISSING");

    return {
        "Content-Type": "application/json",
        ...(token ? { "Authorization": `Bearer ${token}` } : {}),
        ...(accessToken ? { "x-access-token": accessToken } : {}),
        ...(sessionId ? { "x-session-id": sessionId } : {}),
    };
};

const refreshSession = async (): Promise<string | null> => {
    const refreshToken = localStorage.getItem("genofx:refreshToken");
    const username = localStorage.getItem("genofx:username");

    if (!refreshToken || !username) return null;

    try {
        const response = await fetch(`${apiBase}/api/auth/refresh`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ refreshToken, username }),
        });

        if (response.ok) {
            const data = await response.json();
            localStorage.setItem("genofx:token", data.token);
            if (data.accessToken) {
                localStorage.setItem("genofx:accessToken", data.accessToken);
            }
            if (data.refreshToken) {
                localStorage.setItem("genofx:refreshToken", data.refreshToken);
            }
            return data.token;
        }
    } catch (error) {
        console.error("Refresh error:", error);
    }
    return null;
};

const request = async (url: string, config: RequestConfig = {}): Promise<Response> => {
    let fullUrl = url.startsWith("http") ? url : `${apiBase}${url}`;

    // Add query params if provided
    if (config.params) {
        const params = new URLSearchParams();
        Object.entries(config.params).forEach(([key, value]) => {
            if (value !== undefined && value !== null) {
                params.append(key, String(value));
            }
        });
        const queryString = params.toString();
        if (queryString) {
            fullUrl += (fullUrl.includes('?') ? '&' : '?') + queryString;
        }
    }

    let response = await fetch(fullUrl, {
        ...config,
        headers: {
            ...getAuthHeaders(),
            ...config.headers,
        },
    });

    // Handle token refresh
    if (response.status === 401) {
        const newToken = await refreshSession();
        if (newToken) {
            response = await fetch(fullUrl, {
                ...config,
                headers: {
                    ...getAuthHeaders(),
                    ...config.headers,
                },
            });
        }
        // Don't auto-redirect on 401 - let the component handle it
    }

    return response;
};

// Axios-like interface for easier usage
export const api = {
    get: async (url: string, config?: RequestConfig) => {
        const response = await request(`/api${url}`, { ...config, method: "GET" });
        if (!response.ok) {
            const error = await response.json().catch(() => ({ message: "Request failed" }));
            throw new Error(error.message || `Request failed with status ${response.status}`);
        }
        return { data: await response.json() };
    },

    post: async (url: string, data?: unknown, config?: RequestConfig) => {
        const response = await request(`/api${url}`, {
            ...config,
            method: "POST",
            body: data ? JSON.stringify(data) : undefined,
        });
        if (!response.ok) {
            const error = await response.json().catch(() => ({ message: "Request failed" }));
            throw new Error(error.message || `Request failed with status ${response.status}`);
        }
        return { data: await response.json() };
    },

    put: async (url: string, data?: unknown, config?: RequestConfig) => {
        const response = await request(`/api${url}`, {
            ...config,
            method: "PUT",
            body: data ? JSON.stringify(data) : undefined,
        });
        if (!response.ok) {
            const error = await response.json().catch(() => ({ message: "Request failed" }));
            throw new Error(error.message || `Request failed with status ${response.status}`);
        }
        return { data: await response.json() };
    },

    patch: async (url: string, data?: unknown, config?: RequestConfig) => {
        const response = await request(`/api${url}`, {
            ...config,
            method: "PATCH",
            body: data ? JSON.stringify(data) : undefined,
        });
        if (!response.ok) {
            const error = await response.json().catch(() => ({ message: "Request failed" }));
            throw new Error(error.message || `Request failed with status ${response.status}`);
        }
        return { data: await response.json() };
    },

    delete: async (url: string, config?: RequestConfig) => {
        const response = await request(`/api${url}`, { ...config, method: "DELETE" });
        if (!response.ok) {
            const error = await response.json().catch(() => ({ message: "Request failed" }));
            throw new Error(error.message || `Request failed with status ${response.status}`);
        }
        return { data: await response.json() };
    },
};
