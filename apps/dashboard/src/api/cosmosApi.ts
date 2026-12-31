/**
 * Cosmos API Client
 *
 * v3 wrapper around osApi.ts that uses Cosmo terminology.
 * The underlying backend endpoints still use "session" / "workspace" terms;
 * this layer translates so frontend code can talk in v3 terms.
 *
 * Decision: May 25, 2026 — see .kiro/CLOUD_OS_V3_DECISIONS.md
 */

import CONFIG from '@/config/env';
import * as osApi from './osApi';
import { getAuthHeaders } from './osApi';
import type { Session, SessionStatus, SessionStatusResponse, StartSessionResponse } from './osApi';

// ─── Public types (v3 naming) ────────────────────────────────────────────────

type CosmoStatus = 'idle' | 'running' | 'paused' | 'stopped' | 'error';
type CosmoTier = 'free' | 'standard' | 'plus' | 'pro' | 'max';

export interface Cosmo {
  /** Unique cosmo ID (DB row id of os_session or workspace, depending on resolution) */
  id: string;
  /** User-visible name (e.g. "Ubuntu 22.04", "Dev Box") */
  name: string;
  /** Account this cosmo belongs to */
  accountId: string;
  /** Container ID when running */
  containerId?: string;
  /** Current state */
  status: CosmoStatus;
  /** Tier — drives RAM/vCPU and pricing */
  tier: CosmoTier;
  /** RAM allocation in GB (2 for free, 4/8/16/32 for paid) */
  ramGb: number;
  /** vCPU allocation (2 for free, 4 for paid) */
  vCpu: number;
  /** When session started (if running) */
  startedAt?: string;
  /** Last activity timestamp */
  lastActivityAt?: string;
  /** Cumulative duration in ms for current billing period */
  monthlyDurationMs?: number;
  createdAt: string;
  updatedAt: string;
}

export interface CosmoUsage {
  cosmoId: string;
  /** Daily compute used in minutes (free tier limit = 45 baseline + ad extensions) */
  dailyMinutes: number;
  /** Daily limit including ad-extensions earned */
  dailyMinutesLimit: number;
  /** Storage used in GB */
  storageGb: number;
  /** Storage included in plan in GB */
  storageGbIncluded: number;
  /** Whether the user can earn more time by watching a rewarded ad */
  canEarnTime: boolean;
  /** Ad-time earned today in minutes */
  earnedAdMinutes: number;
}

// ─── Adapter functions ───────────────────────────────────────────────────────

/**
 * List all Cosmos for the current account.
 * Backend still calls these "sessions" inside a "workspace". The v3 model
 * treats each long-lived workspace as one Cosmo.
 */
export async function listCosmos(accountId?: string): Promise<Cosmo[]> {
  const wsId = accountId || localStorage.getItem('genofx:current_workspace_id') || 'default';
  const sessions = await osApi.listSessions(wsId);
  return sessions.map(sessionToCosmo);
}

/**
 * Get one Cosmo by ID with current status.
 */
async function getCosmo(cosmoId: string): Promise<Cosmo & { runtime?: SessionStatusResponse }> {
  const status = await osApi.getSessionStatus(cosmoId);
  return {
    id: cosmoId,
    name: 'Ubuntu Cloud OS', // TODO wire real name from backend cosmo metadata
    accountId: localStorage.getItem('genofx:current_workspace_id') || 'default',
    status: mapStatus(status.status),
    tier: 'free',
    ramGb: 2,
    vCpu: 2,
    startedAt: status.lastActivity,
    lastActivityAt: status.lastActivity,
    createdAt: status.lastActivity,
    updatedAt: status.lastActivity,
    runtime: status,
  };
}

/**
 * Open / launch a Cosmo. If it doesn't exist yet, this creates it.
 */
async function launchCosmo(accountId?: string, options?: { name?: string; tier?: CosmoTier }): Promise<StartSessionResponse> {
  const wsId = accountId || localStorage.getItem('genofx:current_workspace_id') || 'default';
  // Backend startSession is the launch primitive. Future: add cosmoId param so
  // we resume an existing cosmo instead of creating a new one each time.
  return osApi.startSession(wsId);
}

/**
 * Pause / stop a Cosmo (preserves data, releases compute).
 */
async function pauseCosmo(cosmoId: string): Promise<void> {
  return osApi.stopSession(cosmoId);
}

/**
 * Stop a Cosmo (alias for pause; UI may distinguish later).
 */
async function stopCosmo(cosmoId: string): Promise<void> {
  return osApi.stopSession(cosmoId);
}

/**
 * Rename a Cosmo. UI-only metadata for now (backend doesn't store cosmo name yet).
 * Persists to localStorage so the sidebar reflects it across reloads.
 */
export async function renameCosmo(cosmoId: string, newName: string): Promise<void> {
  const trimmed = newName.trim();
  if (!trimmed) throw new Error('Name cannot be empty');
  if (trimmed.length > 60) throw new Error('Name is too long (max 60 chars)');
  const key = `genofx:cosmo:name:${cosmoId}`;
  localStorage.setItem(key, trimmed);
  window.dispatchEvent(new CustomEvent('GENOFX_COSMO_UPDATED', { detail: { cosmoId, name: trimmed } }));
}

/**
 * Delete a Cosmo. Calls the underlying session stop + workspace delete endpoint.
 * Free-tier accounts get one Cosmo back after delete; Enterprise lines on Polar
 * are cancelled separately by the billing webhook.
 */
export async function deleteCosmo(cosmoId: string, opts?: { confirmName?: string; expectedName?: string }): Promise<void> {
  if (opts?.expectedName !== undefined && opts?.confirmName !== opts?.expectedName) {
    throw new Error('Confirmation text does not match. Type the Cosmo name exactly.');
  }
  // Best-effort stop first so we don't orphan a Fargate task.
  try { await osApi.stopSession(cosmoId); } catch { /* ignore — may already be stopped */ }

  const apiBase = (CONFIG as { API_BASE?: string }).API_BASE || (CONFIG as { apiBase?: string }).apiBase || '';
  const headers = await getAuthHeaders();
  const res = await fetch(`${apiBase}/api/cosmos/${encodeURIComponent(cosmoId)}`, {
    method: 'DELETE',
    headers,
  });
  if (!res.ok && res.status !== 404) {
    let msg = `Failed to delete cosmo (${res.status})`;
    try { const data = await res.json(); if (data.error) msg = data.error; } catch { /* not json */ }
    throw new Error(msg);
  }
  localStorage.removeItem(`genofx:cosmo:name:${cosmoId}`);
  window.dispatchEvent(new CustomEvent('GENOFX_COSMO_UPDATED', { detail: { cosmoId, deleted: true } }));
}

/**
 * Get usage for a Cosmo. Hits the v3 backend endpoint when available and falls
 * back to local estimates from session duration if it's not yet wired.
 */
export async function getCosmoUsage(cosmoId: string): Promise<CosmoUsage> {
  const apiBase = (CONFIG as { API_BASE?: string }).API_BASE || (CONFIG as { apiBase?: string }).apiBase || '';
  // Try the real v3 endpoint first
  try {
    const headers = await getAuthHeaders();
    const res = await fetch(`${apiBase}/api/cosmos/${encodeURIComponent(cosmoId)}/usage`, { headers });
    if (res.ok) {
      const data = await res.json();
      return {
        cosmoId,
        dailyMinutes: data?.compute_minutes_today?.used ?? 0,
        dailyMinutesLimit: data?.compute_minutes_today?.limit ?? 45,
        storageGb: data?.storage?.used ?? 0,
        storageGbIncluded: data?.storage?.limit ?? 5,
        canEarnTime: (data?.compute_minutes_today?.used ?? 0) < 270,
        earnedAdMinutes: 0,
      };
    }
  } catch {
    // network or 404 — fall through to local estimate
  }

  // Local fallback — duration-based estimate
  let dailyMinutes = 0;
  try {
    const status = await osApi.getSessionStatus(cosmoId);
    dailyMinutes = Math.floor((status.duration || 0) / 60_000);
  } catch {
    // session may not exist yet
  }
  return {
    cosmoId,
    dailyMinutes,
    dailyMinutesLimit: 45,
    storageGb: 0,
    storageGbIncluded: 5,
    canEarnTime: dailyMinutes < 270,
    earnedAdMinutes: 0,
  };
}

// ─── Session API (noVNC iframe flow) ─────────────────────────────────────────

export type CosmoSessionStatus = 'PROVISIONING' | 'PENDING' | 'RUNNING' | 'STOPPED' | 'ERROR';

export interface CosmoSessionResponse {
  session: {
    id: string;
    cosmoId: string;
    status: CosmoSessionStatus;
    connectionUrl?: string;
    containerId?: string;
    startedAt?: string;
    error?: string;
  };
}

/**
 * Start a session for a Cosmo.
 * Triggers container provisioning on the backend.
 * Poll getCosmoSession() until status becomes RUNNING to get the connectionUrl.
 */
export async function startCosmoSession(cosmoId: string): Promise<CosmoSessionResponse> {
  const apiBase = (CONFIG as { API_BASE?: string }).API_BASE || (CONFIG as { apiBase?: string }).apiBase || '';
  const headers = await getAuthHeaders();
  const res = await fetch(`${apiBase}/api/cosmos/${encodeURIComponent(cosmoId)}/session/start`, {
    method: 'POST',
    headers,
  });
  if (!res.ok) {
    let msg = `Failed to start session (${res.status})`;
    try { const data = await res.json(); if (data.error) msg = data.error; } catch { /* not json */ }
    throw new Error(msg);
  }
  return res.json();
}

/**
 * Stop the running session for a Cosmo.
 */
export async function stopCosmoSession(cosmoId: string): Promise<void> {
  const apiBase = (CONFIG as { API_BASE?: string }).API_BASE || (CONFIG as { apiBase?: string }).apiBase || '';
  const headers = await getAuthHeaders();
  const res = await fetch(`${apiBase}/api/cosmos/${encodeURIComponent(cosmoId)}/session/stop`, {
    method: 'POST',
    headers,
  });
  if (!res.ok && res.status !== 404) {
    let msg = `Failed to stop session (${res.status})`;
    try { const data = await res.json(); if (data.error) msg = data.error; } catch { /* not json */ }
    throw new Error(msg);
  }
}

/**
 * Get the current session for a Cosmo (status + connectionUrl when RUNNING).
 * Poll this every 3 seconds until status === 'RUNNING'.
 */
export async function getCosmoSession(cosmoId: string): Promise<CosmoSessionResponse> {
  const apiBase = (CONFIG as { API_BASE?: string }).API_BASE || (CONFIG as { apiBase?: string }).apiBase || '';
  const headers = await getAuthHeaders();
  const res = await fetch(`${apiBase}/api/cosmos/${encodeURIComponent(cosmoId)}/session`, {
    headers,
  });
  if (!res.ok) {
    let msg = `Failed to get session (${res.status})`;
    try { const data = await res.json(); if (data.error) msg = data.error; } catch { /* not json */ }
    throw new Error(msg);
  }
  return res.json();
}

// ─── Rewarded Time ───────────────────────────────────────────────────────────

/**
 * Earn additional compute minutes by watching a rewarded ad.
 * Returns the new daily limit after the reward is credited.
 */
export async function claimRewardedTime(cosmoId: string, adId: string): Promise<{ dailyMinutesLimit: number; earnedAdMinutes: number }> {
  // TODO: wire to real backend endpoint that verifies ad completion (server-to-server with ad network)
  // and increments the daily allowance. For now, optimistic stub.
  const usage = await getCosmoUsage(cosmoId);
  const newLimit = Math.min(usage.dailyMinutesLimit + 20, 270);
  return {
    dailyMinutesLimit: newLimit,
    earnedAdMinutes: usage.earnedAdMinutes + 20,
  };
}

// ─── Internal helpers ────────────────────────────────────────────────────────

function sessionToCosmo(s: Session): Cosmo {
  const overrideName = (typeof window !== 'undefined' && window.localStorage)
    ? localStorage.getItem(`genofx:cosmo:name:${s.id}`)
    : null;
  return {
    id: s.id,
    name: overrideName || 'Ubuntu Cloud OS', // backend doesn't store cosmo name yet — UI default
    accountId: s.workspaceId,
    containerId: s.containerId,
    status: mapStatus(s.status),
    tier: ramTierToCosmoTier(s.ramTier),
    ramGb: parseRamGb(s.ramTier),
    vCpu: s.ramTier && s.ramTier !== '2gb' ? 4 : 2,
    startedAt: s.startTime,
    lastActivityAt: s.lastActivity,
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
  };
}

function mapStatus(s: SessionStatus | string): CosmoStatus {
  switch (s) {
    case 'running': return 'running';
    case 'idle': return 'idle';
    case 'stopped': return 'stopped';
    case 'error': return 'error';
    default: return 'idle';
  }
}

function ramTierToCosmoTier(ram?: string): CosmoTier {
  switch (ram) {
    case '2gb': return 'free';
    case '4gb': return 'standard';
    case '8gb': return 'plus';
    case '16gb': return 'pro';
    case '32gb': return 'max';
    default: return 'free';
  }
}

function parseRamGb(ram?: string): number {
  if (!ram) return 2;
  const m = ram.match(/(\d+)/);
  return m ? parseInt(m[1], 10) : 2;
}
