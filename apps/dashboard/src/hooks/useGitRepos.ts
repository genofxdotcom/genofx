/**
 * useGitRepos — loads, searches and pages a user's repositories from GET /api/git/repos.
 *
 * The server indexes ALL of the account's repos once (cached) and searches that full index, so:
 *  - search finds ANY repo, not just the ones already on screen;
 *  - the first page is small (50) and fast; more load on scroll;
 *  - failures are EXPLICIT (`error.code`), never a silent empty list — the old picker did `r.ok ? … : null`
 *    and showed "No repositories found" for a dead token, which is indistinguishable from a real empty account.
 *
 * Client behaviour: debounced query, one in-flight request per query (older ones are aborted/ignored),
 * stale-while-revalidate for instant re-opens, de-duplicated append.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAuthFetch } from '@/hooks/useAuthFetch';
import type { GitProvider } from '@/lib/gitConnect';

export interface GitRepo {
  id: string;
  provider: GitProvider;
  full_name: string;
  name: string;
  owner?: string;
  private: boolean;
  fork?: boolean;
  archived?: boolean;
  default_branch: string;
  html_url: string;
  clone_url: string;
  language: string | null;
  updated_at: string | null;
  description?: string;
  /** GitHub App tokens: can the GenofX app read this repo? (null/undefined = not applicable) */
  app_access?: boolean | null;
}

export interface GitInstallation { id: number; account?: string; type?: string; selection?: string; configure_url?: string; repo_count: number; failed?: boolean }

export interface RepoMeta {
  total: number;            // all repos in the account's index
  matched: number;          // repos matching the current query
  partial: boolean;         // some pages failed to load — list is incomplete (NOT silent)
  truncated: boolean;       // hit the server's safety ceiling
  sso_partial: boolean;     // GitHub withheld org repos (SSO / app restrictions)
  stale: boolean;           // served from an older index because the provider was unreachable
  auth_kind: 'app' | 'oauth' | null;
  installations: GitInstallation[] | null;
  no_installation: boolean; // GitHub App authorised but installed on nothing
  private_without_access: number; // private repos the user can see but the GenofX app cannot read yet
  app_access_count: number | null;
  manage_url: string | null;
}

export interface RepoError { code: string; message: string; retryAfter?: number }

type Status = 'idle' | 'loading' | 'ready' | 'error';
interface Entry { at: number; repos: GitRepo[]; meta: RepoMeta; hasMore: boolean }

const PAGE = 50;
const FRESH_MS = 30_000;
const cache = new Map<string, Entry>();   // first page of each (account, query)

const EMPTY_META: RepoMeta = { total: 0, matched: 0, partial: false, truncated: false, sso_partial: false, stale: false, auth_kind: null, installations: null, no_installation: false, private_without_access: 0, app_access_count: null, manage_url: null };

const CODE_BY_STATUS: Record<number, string> = { 0: 'network', 404: 'not_connected', 424: 'reconnect_required', 429: 'rate_limited' };

export function invalidateGitReposCache() { cache.clear(); }

export function useGitRepos({ provider, accountId, query, enabled = true }: {
  provider: GitProvider | null;
  accountId: string | null;
  query: string;
  enabled?: boolean;
}) {
  const authFetch = useAuthFetch();
  const fetchRef = useRef(authFetch);
  fetchRef.current = authFetch;               // keep the latest fn without re-triggering effects

  const [debounced, setDebounced] = useState(query.trim());
  useEffect(() => {
    const q = query.trim();
    if (!q) { setDebounced(''); return; }     // clearing the box is instant
    const t = setTimeout(() => setDebounced(q), 220);
    return () => clearTimeout(t);
  }, [query]);

  const [repos, setRepos] = useState<GitRepo[]>([]);
  const [meta, setMeta] = useState<RepoMeta>(EMPTY_META);
  const [hasMore, setHasMore] = useState(false);
  const [status, setStatus] = useState<Status>('idle');
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<RepoError | null>(null);
  const seq = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  const request = useCallback(async (offset: number, refresh: boolean, signal: AbortSignal) => {
    const qs = new URLSearchParams({ provider: provider!, offset: String(offset), limit: String(PAGE) });
    if (accountId) qs.set('account_id', accountId);
    if (debounced) qs.set('q', debounced);
    if (refresh) qs.set('refresh', '1');
    const res = await fetchRef.current(`/api/git/repos?${qs.toString()}`, { signal });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      const code = body.code || CODE_BY_STATUS[res.status] || 'upstream';
      const message = code === 'network' ? 'Can’t reach GenofX — check your connection.' : (body.error || 'Could not load repositories.');
      throw { code, message, retryAfter: body.retry_after } as RepoError;
    }
    const m: RepoMeta = {
      total: body.total ?? 0, matched: body.matched ?? 0, partial: !!body.partial, truncated: !!body.truncated,
      sso_partial: !!body.sso_partial, stale: !!body.stale, auth_kind: body.auth_kind ?? null,
      installations: body.installations ?? null, no_installation: !!body.no_installation, private_without_access: body.private_without_access ?? 0, app_access_count: body.app_access_count ?? null, manage_url: body.manage_url ?? null,
    };
    return { repos: (body.repos || []) as GitRepo[], meta: m, hasMore: !!body.has_more };
  }, [provider, accountId, debounced]);

  const loadFirst = useCallback(async (refresh = false) => {
    if (!enabled || !provider) { setStatus('idle'); return; }
    abortRef.current?.abort();
    const ctl = new AbortController(); abortRef.current = ctl;
    const my = ++seq.current;
    const key = `${provider}:${accountId || ''}:${debounced}`;
    const hit = cache.get(key);
    if (hit && !refresh) {                                   // stale-while-revalidate
      setRepos(hit.repos); setMeta(hit.meta); setHasMore(hit.hasMore); setError(null); setStatus('ready');
      if (Date.now() - hit.at < FRESH_MS) return;
    } else {
      setStatus('loading'); setError(null);
      if (!hit) { setRepos([]); setHasMore(false); }
    }
    try {
      const r = await request(0, refresh, ctl.signal);
      if (my !== seq.current) return;                        // superseded by a newer query
      cache.set(key, { at: Date.now(), ...r });
      setRepos(r.repos); setMeta(r.meta); setHasMore(r.hasMore); setError(null); setStatus('ready');
    } catch (e: any) {
      if (my !== seq.current || ctl.signal.aborted) return;
      if (hit && !refresh) return;                           // keep showing the cached list if revalidation fails
      setError(e && e.code ? e : { code: 'upstream', message: 'Could not load repositories.' });
      setStatus('error');
    }
  }, [enabled, provider, accountId, debounced, request]);

  useEffect(() => { loadFirst(false); return () => { abortRef.current?.abort(); }; }, [loadFirst]);

  const loadMore = useCallback(async () => {
    if (status !== 'ready' || !hasMore || loadingMore || !provider) return;
    const ctl = new AbortController();
    const my = seq.current;
    setLoadingMore(true);
    try {
      const r = await request(repos.length, false, ctl.signal);
      if (my !== seq.current) return;
      setRepos((prev) => { const seen = new Set(prev.map((x) => x.id)); return [...prev, ...r.repos.filter((x) => !seen.has(x.id))]; });
      setHasMore(r.hasMore); setMeta(r.meta);
    } catch (e: any) {
      if (my === seq.current) setError(e && e.code ? e : { code: 'upstream', message: 'Could not load more repositories.' });
    } finally { setLoadingMore(false); }
  }, [status, hasMore, loadingMore, provider, request, repos.length]);

  return {
    repos, meta, hasMore, status, error, loadingMore,
    searching: query.trim() !== debounced,                   // typed but not sent yet
    loadMore,
    retry: useCallback(() => loadFirst(false), [loadFirst]),
    refresh: useCallback(() => loadFirst(true), [loadFirst]),
  };
}
