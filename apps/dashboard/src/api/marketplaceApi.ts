/**
 * Marketplace API — Frontend client for GenofX Apps Marketplace
 */

const API_URL = import.meta.env.VITE_API_BASE || import.meta.env.VITE_API_URL || 'https://api.genofx.com';

function getToken(): string {
  return localStorage.getItem('genofx:token') || localStorage.getItem('token') || '';
}

async function authFetch(endpoint: string, options: RequestInit = {}) {
  const token = getToken();
  const res = await fetch(`${API_URL}${endpoint}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  });
  if (!res.ok) {
    const error = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(error.error || error.message || `API Error ${res.status}`);
  }
  return res.json();
}

// Types
export interface MarketplaceApp {
  id: number;
  name: string;
  slug: string;
  docker_image: string;
  description: string;
  category: string;
  port: number;
  app_type: 'streaming' | 'web';
  icon_url: string | null;
  author: string | null;
  license: string | null;
  is_featured: boolean;
  created_at: string;
}

interface Deployment {
  id: number;
  status: 'launching' | 'running' | 'stopped' | 'failed';
  started_at: string;
  stopped_at: string | null;
  task_arn: string | null;
  name: string | null;
  slug: string | null;
  docker_image: string | null;
  port: number | null;
  app_type: string | null;
  icon_url: string | null;
  category: string | null;
}

interface PinnedApp {
  app_type: 'software' | 'marketplace';
  app_slug: string;
  pin_order: number;
  name: string | null;
  icon_url: string | null;
  category: string | null;
}

export interface SoftwareItem {
  id: number;
  name: string;
  slug: string;
  description: string;
  icon_url: string | null;
  category: string;
  port: number;
  docker_image: string;
  app_type: string;
  status: string;
}

interface Submission {
  id: number;
  name: string;
  docker_hub_url: string;
  description: string;
  status: 'pending' | 'approved' | 'rejected';
  reviewer_notes: string | null;
  created_at: string;
}

// Marketplace Apps
export async function getMarketplaceApps(params?: { category?: string; search?: string; featured?: boolean; app_type?: string }) {
  const query = new URLSearchParams();
  if (params?.category) query.set('category', params.category);
  if (params?.search) query.set('search', params.search);
  if (params?.featured) query.set('featured', 'true');
  if (params?.app_type) query.set('app_type', params.app_type);
  const data = await authFetch(`/api/marketplace/apps?${query.toString()}`);
  return data.apps as MarketplaceApp[];
}

async function getMarketplaceApp(slug: string) {
  const data = await authFetch(`/api/marketplace/apps/${slug}`);
  return data.app as MarketplaceApp;
}

async function getMarketplaceCategories() {
  const data = await authFetch('/api/marketplace/categories');
  return data.categories as { category: string; count: number }[];
}

// Deploy
async function deployApp(params: { appSlug?: string; dockerImage?: string; port?: number; appType?: string }) {
  return authFetch('/api/marketplace/deploy', { method: 'POST', body: JSON.stringify(params) });
}

async function stopDeployment(id: number) {
  return authFetch(`/api/marketplace/deploy/${id}`, { method: 'DELETE' });
}

async function getDeployments() {
  const data = await authFetch('/api/marketplace/deployments');
  return data.deployments as Deployment[];
}

// Submit
export async function submitApp(params: { dockerImage: string; name: string; description?: string; port?: number; category?: string }) {
  return authFetch('/api/marketplace/submit', { method: 'POST', body: JSON.stringify(params) });
}

async function getSubmissions() {
  const data = await authFetch('/api/marketplace/submissions');
  return data.submissions as Submission[];
}

// Pinning
async function pinApp(appSlug: string, appType: 'software' | 'marketplace' = 'marketplace') {
  return authFetch('/api/marketplace/pin', { method: 'POST', body: JSON.stringify({ appSlug, appType }) });
}

async function unpinApp(slug: string, type: 'software' | 'marketplace' = 'marketplace') {
  return authFetch(`/api/marketplace/pin/${slug}?type=${type}`, { method: 'DELETE' });
}

async function getPinnedApps() {
  const data = await authFetch('/api/marketplace/pins');
  return data.pins as PinnedApp[];
}

// Software Catalog
export async function getSoftwareCatalog(params?: { category?: string; search?: string }) {
  const query = new URLSearchParams();
  if (params?.category) query.set('category', params.category);
  if (params?.search) query.set('search', params.search);
  const data = await authFetch(`/api/software/catalog?${query.toString()}`);
  return data.software as SoftwareItem[];
}

async function getSoftwareDetail(slug: string) {
  const data = await authFetch(`/api/software/catalog/${slug}`);
  return data.software as SoftwareItem;
}

// Build
async function buildSoftware(params: { name: string; installCommand?: string; dockerfile?: string; dockerImage?: string; port?: number; category?: string; description?: string }) {
  return authFetch('/api/software/build', { method: 'POST', body: JSON.stringify(params) });
}

async function getBuildStatus(buildId: string) {
  return authFetch(`/api/software/build/${buildId}`);
}

async function publishSoftware(slug: string) {
  return authFetch('/api/software/build/publish', { method: 'POST', body: JSON.stringify({ slug }) });
}
