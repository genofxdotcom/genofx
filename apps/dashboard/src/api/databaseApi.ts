import { toast } from "sonner";
import CONFIG from "@/config/env";

// NEW: Uses workspace router for automatic isolation
// All requests go through /api/ws/:workspaceId/database/*
const getApiBase = () => {
    const wsId = localStorage.getItem("genofx:current_workspace_id");
    if (!wsId) throw new Error("No workspace selected");
    return `${CONFIG.API_BASE}/api/ws/${wsId}/database`;
};

export interface ColumnConstraints {
    min?: number;
    max?: number;
    maxLength?: number;
    pattern?: string;
    required?: boolean;
    maxFileSize?: number;  // in bytes
    allowedFileTypes?: string[];  // e.g., ['image/*', 'application/pdf']
}

export interface Column {
    id: string;
    name: string;
    type: "text" | "richtext" | "number" | "select" | "multiselect" | "status" |
    "date" | "checkbox" | "url" | "email" | "phone" | "file" | "media" | "person" |
    "rating" | "currency" | "formula" | "relation" | "rollup" | "tag" |
    "createdtime" | "createdby" | "lasteditedtime" | "lasteditedby" | "boolean" | "reference" |
    "created_at" | "created_by" | "updated_at" | "updated_by";
    options?: string[];
    required?: boolean;  // Indicates if this field is required
    constraints?: ColumnConstraints;
    defaultValue?: any;
    tagColors?: Record<string, string>;  // For tag colors
    relationTableId?: string;  // For relation columns
}

export interface Table {
    id?: string;  // Table ID (tb_XXXXXXXXXXXX)
    name: string;
    columns: Column[];
    updatedAt?: string;
    record_count?: number;
    settings?: {
        limitOneResponse?: boolean;
    };
}

export interface Row {
    id: string;
    [key: string]: any;
}

const getHeaders = () => {
    const token = localStorage.getItem("genofx:token");
    return {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${token}`
    };
};

const getWorkspaceId = () => localStorage.getItem("genofx:current_workspace_id");

// --- API Functions ---

export const listTables = async (): Promise<Table[]> => {
    const wsId = getWorkspaceId();
    if (!wsId) throw new Error("No workspace selected");

    const res = await fetch(`${getApiBase()}/tables`, { headers: getHeaders() });
    if (!res.ok) throw new Error("Failed to list tables");
    return res.json();
};

export const createTable = async (name: string, columns: Column[] = []): Promise<Table> => {
    const wsId = getWorkspaceId();
    if (!wsId) throw new Error("No workspace selected");

    const res = await fetch(`${getApiBase()}/tables`, {
        method: "POST",
        headers: getHeaders(),
        body: JSON.stringify({ name, columns })
    });
    if (!res.ok) throw new Error("Failed to create table");
    return res.json();
};

export const getTable = async (tableName: string): Promise<Table> => {
    const wsId = getWorkspaceId();
    if (!wsId) throw new Error("No workspace selected");

    const res = await fetch(`${getApiBase()}/tables/${tableName}`, { headers: getHeaders() });
    if (!res.ok) throw new Error("Failed to get table");
    return res.json();
};

export const updateTable = async (tableName: string, updates: Partial<Table>): Promise<Table> => {
    const wsId = getWorkspaceId();
    if (!wsId) throw new Error("No workspace selected");

    const res = await fetch(`${getApiBase()}/tables/${tableName}`, {
        method: "PUT",
        headers: getHeaders(),
        body: JSON.stringify(updates)
    });
    if (!res.ok) throw new Error("Failed to update table");
    return res.json();
};

export const getRows = async (tableName: string, filters?: Record<string, any>): Promise<Row[]> => {
    const wsId = getWorkspaceId();
    if (!wsId) throw new Error("No workspace selected");

    const url = new URL(`${window.location.origin}${getApiBase()}/tables/${tableName}/rows`);
    if (filters) {
        Object.entries(filters).forEach(([key, value]) => {
            if (value !== undefined && value !== null && value !== '') {
                url.searchParams.append(`filter_${key}`, String(value));
            }
        });
    }

    const res = await fetch(url.toString(), { headers: getHeaders() });
    if (!res.ok) throw new Error("Failed to get rows");
    return res.json();
};

export const createRow = async (tableName: string, row: Partial<Row>): Promise<Row> => {
    const res = await fetch(`${getApiBase()}/tables/${tableName}/rows`, {
        method: "POST",
        headers: getHeaders(),
        body: JSON.stringify(row)
    });
    if (!res.ok) throw new Error("Failed to create row");
    return res.json();
};

export const updateRow = async (tableName: string, rowId: string, updates: Partial<Row>): Promise<Row> => {
    const wsId = getWorkspaceId();
    if (!wsId) throw new Error("No workspace selected");

    const res = await fetch(`${getApiBase()}/tables/${tableName}/records/${rowId}`, {
        method: "PUT",
        headers: getHeaders(),
        body: JSON.stringify({ updates })
    });
    if (!res.ok) throw new Error("Failed to update row");
    const data = await res.json();
    return data.record;
};

export const deleteRow = async (tableName: string, rowId: string): Promise<void> => {
    const wsId = getWorkspaceId();
    if (!wsId) throw new Error("No workspace selected");

    console.log('[DELETE] Deleting row:', { tableName, rowId, wsId });

    const res = await fetch(`${getApiBase()}/tables/${tableName}/rows/${rowId}`, {
        method: "DELETE",
        headers: getHeaders()
    });

    if (!res.ok) {
        const errorText = await res.text();
        console.error('[DELETE] Failed:', res.status, errorText);
        throw new Error(`Failed to delete row: ${res.status} - ${errorText}`);
    }

    console.log('[DELETE] Success');
};

// Bulk Delete Rows
export interface BulkDeleteResult {
    deleted: number;
    errors: string[];
}

export const bulkDeleteRows = async (tableName: string, rowIds: string[]): Promise<BulkDeleteResult> => {
    const wsId = getWorkspaceId();
    if (!wsId) throw new Error("No workspace selected");

    console.log('[BULK DELETE] Deleting rows:', { tableName, count: rowIds.length });

    const res = await fetch(`${getApiBase()}/tables/${tableName}/rows/bulk-delete`, {
        method: "POST",
        headers: getHeaders(),
        body: JSON.stringify({ rowIds })
    });

    if (!res.ok) {
        const errorText = await res.text();
        console.error('[BULK DELETE] Failed:', res.status, errorText);
        throw new Error(`Failed to bulk delete: ${res.status} - ${errorText}`);
    }

    const result = await res.json();
    console.log('[BULK DELETE] Success:', result);
    return result;
};

// Bulk Duplicate Rows
export interface BulkDuplicateResult {
    duplicated: number;
    newRows: Row[];
    errors: string[];
}

export const bulkDuplicateRows = async (tableName: string, rowIds: string[]): Promise<BulkDuplicateResult> => {
    const wsId = getWorkspaceId();
    if (!wsId) throw new Error("No workspace selected");

    console.log('[BULK DUPLICATE] Duplicating rows:', { tableName, count: rowIds.length });

    const res = await fetch(`${getApiBase()}/tables/${tableName}/rows/bulk-duplicate`, {
        method: "POST",
        headers: getHeaders(),
        body: JSON.stringify({ rowIds })
    });

    if (!res.ok) {
        const errorText = await res.text();
        console.error('[BULK DUPLICATE] Failed:', res.status, errorText);
        throw new Error(`Failed to bulk duplicate: ${res.status} - ${errorText}`);
    }

    const result = await res.json();
    console.log('[BULK DUPLICATE] Success:', result);
    return result;
};

// Rename Table
export const renameTable = async (tableName: string, newName: string): Promise<void> => {
    const wsId = getWorkspaceId();
    if (!wsId) throw new Error("No workspace selected");

    const res = await fetch(`${getApiBase()}/tables/${tableName}/rename`, {
        method: "PUT",
        headers: getHeaders(),
        body: JSON.stringify({ newName })
    });

    if (!res.ok) {
        const errorText = await res.text();
        throw new Error(`Failed to rename table: ${errorText}`);
    }
};

// Delete Table
export const deleteTable = async (tableName: string): Promise<void> => {
    const wsId = getWorkspaceId();
    if (!wsId) throw new Error("No workspace selected");

    const res = await fetch(`${getApiBase()}/tables/${tableName}`, {
        method: "DELETE",
        headers: getHeaders()
    });

    if (!res.ok) {
        const errorText = await res.text();
        throw new Error(`Failed to delete table: ${errorText}`);
    }
};

// Duplicate Table
export const duplicateTable = async (tableName: string): Promise<void> => {
    const wsId = getWorkspaceId();
    if (!wsId) throw new Error("No workspace selected");

    // Get table data
    const tableData = await getTable(tableName);
    const rows = await getRows(tableName);

    // Create new table with same structure
    const newName = `${tableName}_copy`;
    await createTable(newName, tableData.columns);

    // Copy all rows
    for (const row of rows) {
        const { id, createdAt, updatedAt, ...rowData } = row;
        await createRow(newName, rowData);
    }
};

// Export Table
export const exportTable = async (tableName: string): Promise<void> => {
    const wsId = getWorkspaceId();
    if (!wsId) throw new Error("No workspace selected");

    // Get table data
    const tableData = await getTable(tableName);
    const rows = await getRows(tableName);

    const exportData = {
        name: tableData.name,
        columns: tableData.columns,
        rows: rows,
        exportedAt: new Date().toISOString()
    };

    // Create download
    const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${tableName}_export_${Date.now()}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
};
// Webhooks
const getWebhooks = async (): Promise<any[]> => {
    const wsId = getWorkspaceId();
    if (!wsId) throw new Error("No workspace selected");

    const res = await fetch(`${getApiBase()}/webhooks`, { headers: getHeaders() });
    if (!res.ok) throw new Error("Failed to get webhooks");
    return res.json();
};

const addWebhook = async (webhook: any): Promise<any> => {
    const wsId = getWorkspaceId();
    if (!wsId) throw new Error("No workspace selected");

    const res = await fetch(`${getApiBase()}/webhooks`, {
        method: "POST",
        headers: getHeaders(),
        body: JSON.stringify({ webhook })
    });
    if (!res.ok) throw new Error("Failed to add webhook");
    return res.json();
};

const updateWebhook = async (webhookId: string, updates: any): Promise<any> => {
    const wsId = getWorkspaceId();
    if (!wsId) throw new Error("No workspace selected");

    const res = await fetch(`${getApiBase()}/webhooks/${webhookId}`, {
        method: "PUT",
        headers: getHeaders(),
        body: JSON.stringify({ updates })
    });
    if (!res.ok) throw new Error("Failed to update webhook");
    return res.json();
};

const deleteWebhook = async (webhookId: string): Promise<void> => {
    const wsId = getWorkspaceId();
    if (!wsId) throw new Error("No workspace selected");

    const res = await fetch(`${getApiBase()}/webhooks/${webhookId}`, {
        method: "DELETE",
        headers: getHeaders()
    });
    if (!res.ok) throw new Error("Failed to delete webhook");
};

// File Upload
interface FileUploadResponse {
    uploadUrl: string;
    fileUrl: string;
    key: string;
    fileId: string;
}

const getUploadUrl = async (tableName: string, filename: string, contentType: string): Promise<FileUploadResponse> => {
    const wsId = getWorkspaceId();
    if (!wsId) throw new Error("No workspace selected");

    const res = await fetch(`${getApiBase()}/tables/${tableName}/upload-url`, {
        method: "POST",
        headers: getHeaders(),
        body: JSON.stringify({ filename, contentType })
    });

    if (!res.ok) {
        const errorText = await res.text();
        throw new Error(`Failed to get upload URL: ${errorText}`);
    }

    return res.json();
};

const uploadFileToS3 = async (uploadUrl: string, file: File): Promise<void> => {
    const res = await fetch(uploadUrl, {
        method: "PUT",
        headers: {
            "Content-Type": file.type
        },
        body: file
    });

    if (!res.ok) {
        // XML error from S3
        throw new Error(`Failed to upload to S3: ${res.statusText}`);
    }
};

// Workspace Members
export const getWorkspaceMembers = async (): Promise<any[]> => {
    const wsId = getWorkspaceId();
    if (!wsId) throw new Error("No workspace selected");

    // This route is in workspace routes, not database routes
    const res = await fetch(`${CONFIG.API_BASE}/api/workspaces/${wsId}/members`, {
        headers: getHeaders()
    });

    if (!res.ok) {
        throw new Error("Failed to fetch workspace members");
    }

    const data = await res.json();
    // Return just the user objects from the members list
    return data.members?.map((m: any) => m.user) || [];
};
