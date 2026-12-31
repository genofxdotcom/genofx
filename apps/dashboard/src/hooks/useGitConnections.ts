/**
 * useGitConnections — the SINGLE shared source of truth for GitHub + GitLab connected state.
 *
 * Every git-connection UI (RepoAttachDialog, MultiRepoSelector, GitHubConnectBanner, ProjectInfoPanel)
 * must consume THIS hook — never its own fetch — so they all agree and all benefit from the warm cache.
 *
 * Design:
 * 1. Module-level cache lives outside React so all components share one fetch.
 * 2. A SINGLE module-level fetch function (`runFetch`) is used by both the hook and the prefetch — no
 *    duplicate/divergent code paths. Concurrent callers share one in-flight promise.
 * 3. A genuinely-failed fetch (network error, 0 OK responses) is NEVER cached, so it retries next time
 *    instead of pinning an empty "not connected" for 60s (the "click, go to settings, come back" bug).
 * 4. `loading` stays true until the FIRST genuine result lands. An empty, never-fetched cache must not
 *    read as "not connected".
 */
import { useState, useEffect, useCallback } from 'react';
import { useAuthFetch } from '@/hooks/useAuthFetch';

export interface GitAccount {
  id: string;
  username: string;
  scope?: string;
  connected_at?: string;
  is_default?: boolean;
}

export interface GitConnections {
  github: GitAccount[];
  gitlab: GitAccount[];
  loading: boolean;
  githubConnected: boolean;
  gitlabConnected: boolean;
  anyConnected: boolean;
  refresh: () => void;
}

// ── Module-level cache (shared across all hook instances) ────────────────────
interface CacheEntry {
  github: GitAccount[];
  gitlab: GitAccount[];
  fetchedAt: number;
}
let _cache: CacheEntry | null = null;
let _inflight: Promise<CacheEntry> | null = null;
let _everFetched = false; // true once at least one genuine (anyOk) fetch has completed
const STALE_MS = 60_000;

function isFresh(): boolean {
  return !!_cache && Date.now() - _cache.fetchedAt < STALE_MS;
}

type Listener = (c: CacheEntry) => void;
const _listeners = new Set<Listener>();
function notify(c: CacheEntry) { _listeners.forEach(l => l(c)); }

type Fetcher = (url: string) => Promise<Response>;

/**
 * The one and only fetch. Hits both providers independently; a GitHub success is never lost if GitLab
 * fails. Retries ONCE on a total failure (covers useAuthFetch's status-0 fake Response on a transient
 * network blip). Only a genuine result is cached + broadcast.
 */
async function runFetch(authFetch: Fetcher): Promise<CacheEntry> {
  if (_inflight) return _inflight;
  _inflight = (async () => {
    for (let attempt = 0; attempt < 2; attempt++) {
      const entry: CacheEntry = { github: [], gitlab: [], fetchedAt: Date.now() };
      let ghOk = false, glOk = false;
      await Promise.allSettled([
        authFetch('/api/github/accounts')
          .then(r => { if (r.ok) { ghOk = true; return r.json(); } return null; })
          .then(d => { if (d?.accounts) entry.github = d.accounts; })
          .catch(() => {}),
        authFetch('/api/gitlab/accounts')
          .then(r => { if (r.ok) { glOk = true; return r.json(); } return null; })
          .then(d => { if (d?.accounts) entry.gitlab = d.accounts; })
          .catch(() => {}),
      ]);
      // Cache only when BOTH providers were actually reached (ok). If either had a network-level
      // failure, retry once — otherwise we'd pin an empty list for a provider that merely blipped.
      if (ghOk && glOk) {
        _cache = entry;
        _everFetched = true;
        _inflight = null;
        notify(entry);
        return entry;
      }
      // On the last attempt, accept a partial success (at least one provider reached) rather than
      // returning nothing — but still don't cache a provider we never reached as "empty" permanently.
      if (attempt === 1 && (ghOk || glOk)) {
        _cache = entry;
        _everFetched = true;
        _inflight = null;
        notify(entry);
        return entry;
      }
      if (attempt === 0) await new Promise(r => setTimeout(r, 400));
    }
    _inflight = null;
    return _cache || { github: [], gitlab: [], fetchedAt: 0 };
  })();
  return _inflight;
}

// ── Hook ─────────────────────────────────────────────────────────────────────
export function useGitConnections(): GitConnections {
  const authFetch = useAuthFetch();
  const [state, setState] = useState<CacheEntry>(_cache || { github: [], gitlab: [], fetchedAt: 0 });
  const [loading, setLoading] = useState(!_everFetched);

  useEffect(() => {
    const listener: Listener = (c) => { setState(c); setLoading(false); };
    _listeners.add(listener);
    return () => { _listeners.delete(listener); };
  }, []);

  // On mount: use a fresh cache instantly; otherwise fetch (awaiting any in-flight prefetch).
  useEffect(() => {
    if (isFresh()) { setState(_cache!); setLoading(false); return; }
    setLoading(true);
    runFetch(authFetch).then(c => { setState(c); setLoading(false); }).catch(() => setLoading(false));
  }, [authFetch]);

  // force a re-check (e.g. every time a repo dialog opens, or after connect/disconnect)
  const refresh = useCallback(() => {
    if (isFresh() && _everFetched) { setState(_cache!); setLoading(false); return; }
    setLoading(true);
    runFetch(authFetch).then(c => { setState(c); setLoading(false); }).catch(() => setLoading(false));
  }, [authFetch]);

  return {
    github: state.github,
    gitlab: state.gitlab,
    loading,
    githubConnected: state.github.length > 0,
    gitlabConnected: state.gitlab.length > 0,
    anyConnected: state.github.length > 0 || state.gitlab.length > 0,
    refresh,
  };
}

/** Invalidate the cache after a connect/disconnect so the next read re-fetches. */
export function invalidateGitConnectionsCache() {
  _cache = null;
  _everFetched = false;
}

/**
 * Prefetch at app load (after auth) so the first open of any repo picker is already warm.
 * Delegates to the same runFetch — no divergent logic. Safe to call repeatedly.
 */
export function prefetchGitConnections(authFetch: Fetcher) {
  if (isFresh()) return Promise.resolve(_cache!);
  return runFetch(authFetch);
}
