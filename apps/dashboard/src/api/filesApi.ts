/**
 * Files API Client
 *
 * S3-backed file management operations.
 * Uses path-based API endpoints for a flat file/folder structure.
 */

import CONFIG from '@/config/env';

export interface FileItem {
  name: string;
  path: string;
  type: 'file' | 'folder';
  size?: number;
  modified?: string;
  mime_type?: string;
}

function getAuthHeaders(): HeadersInit {
  const token = localStorage.getItem('genofx:token');
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

/**
 * List files at a given path.
 * GET /api/files?path=/
 */
export async function listFiles(path: string = '/'): Promise<FileItem[]> {
  const url = new URL(`${CONFIG.API_BASE}/api/files`);
  url.searchParams.set('path', path);

  const res = await fetch(url.toString(), { headers: getAuthHeaders() });
  if (!res.ok) throw new Error('Failed to list files');
  const data = await res.json();
  return data.items || [];
}

/**
 * Upload a file.
 * POST /api/files/upload (multipart)
 */
export async function uploadFile(file: File, path: string = '/'): Promise<FileItem> {
  const token = localStorage.getItem('genofx:token');
  const formData = new FormData();
  formData.append('file', file);
  formData.append('path', path);

  const res = await fetch(`${CONFIG.API_BASE}/api/files/upload`, {
    method: 'POST',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: formData,
  });
  if (!res.ok) throw new Error('Failed to upload file');
  const data = await res.json();
  return data.item;
}

/**
 * Delete a file or folder.
 * DELETE /api/files?path=/file.txt
 */
export async function deleteFile(path: string): Promise<void> {
  const url = new URL(`${CONFIG.API_BASE}/api/files`);
  url.searchParams.set('path', path);

  const res = await fetch(url.toString(), {
    method: 'DELETE',
    headers: getAuthHeaders(),
  });
  if (!res.ok) throw new Error('Failed to delete file');
}

/**
 * Create a new folder.
 * POST /api/files/mkdir
 */
export async function createFolder(path: string): Promise<FileItem> {
  const res = await fetch(`${CONFIG.API_BASE}/api/files/mkdir`, {
    method: 'POST',
    headers: getAuthHeaders(),
    body: JSON.stringify({ path }),
  });
  if (!res.ok) throw new Error('Failed to create folder');
  const data = await res.json();
  return data.item;
}

/**
 * Rename a file or folder.
 * PUT /api/files/rename
 */
export async function renameFile(oldPath: string, newPath: string): Promise<FileItem> {
  const res = await fetch(`${CONFIG.API_BASE}/api/files/rename`, {
    method: 'PUT',
    headers: getAuthHeaders(),
    body: JSON.stringify({ oldPath, newPath }),
  });
  if (!res.ok) throw new Error('Failed to rename file');
  const data = await res.json();
  return data.item;
}

/**
 * Get a download URL for a file.
 * GET /api/files/download?path=/file.txt
 */
export async function getDownloadUrl(path: string): Promise<string> {
  const url = new URL(`${CONFIG.API_BASE}/api/files/download`);
  url.searchParams.set('path', path);

  const res = await fetch(url.toString(), { headers: getAuthHeaders() });
  if (!res.ok) throw new Error('Failed to get download URL');
  const data = await res.json();
  return data.url;
}
