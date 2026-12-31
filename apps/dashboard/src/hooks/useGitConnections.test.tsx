/**
 * Verifies the recurring git-provider bug is fixed: a connected user must see the TRUE connected state
 * (and repos) on the FIRST open of a repo picker — never a stale "Connect" prompt — without any
 * navigate-to-settings-and-back dance.
 *
 * We mock useAuthFetch so /api/github/accounts returns a connected account. The shared hook must end
 * up loading=false, githubConnected=true on first use.
 */
import { renderHook, waitFor, act } from '@testing-library/react';

// ── mock useAuthFetch BEFORE importing the hook ──────────────────────────────
let ghAccounts: any[] = [{ id: 'acc-1', username: 'truehannan', is_default: true }];
let glAccounts: any[] = [];
let ghFailFirst = 0; // simulate N transient network failures before success

const authFetchMock = jest.fn(async (url: string) => {
  // jsdom's Response polyfill doesn't implement .json() reliably — use a minimal duck-typed Response.
  const ok = (body: any) => ({ ok: true, status: 200, json: async () => body } as unknown as Response);
  const netFail = () => ({ ok: false, status: 0, json: async () => ({}) } as unknown as Response); // useAuthFetch's network-blip fake
  if (url.includes('/api/github/accounts')) {
    if (ghFailFirst > 0) { ghFailFirst--; return netFail(); }
    return ok({ accounts: ghAccounts });
  }
  if (url.includes('/api/gitlab/accounts')) return ok({ accounts: glAccounts });
  return { ok: false, status: 404, json: async () => ({}) } as unknown as Response;
});

jest.mock('@/hooks/useAuthFetch', () => ({
  useAuthFetch: () => authFetchMock,
}));

// import AFTER the mock
import { useGitConnections, invalidateGitConnectionsCache, prefetchGitConnections } from '@/hooks/useGitConnections';

beforeEach(() => {
  invalidateGitConnectionsCache();
  authFetchMock.mockClear();
  ghAccounts = [{ id: 'acc-1', username: 'truehannan', is_default: true }];
  glAccounts = [];
  ghFailFirst = 0;
});

test('connected user sees githubConnected=true on first use (no stale Connect)', async () => {
  const { result } = renderHook(() => useGitConnections());
  // starts loading (never-fetched cache must NOT read as "not connected")
  expect(result.current.loading).toBe(true);
  expect(result.current.anyConnected).toBe(false); // but loading, so UI shows spinner not Connect
  await waitFor(() => expect(result.current.loading).toBe(false));
  expect(result.current.githubConnected).toBe(true);
  expect(result.current.anyConnected).toBe(true);
  expect(result.current.github[0].username).toBe('truehannan');
});

test('a transient network failure retries and still resolves connected (no cached empty)', async () => {
  ghFailFirst = 1; // first github call fails, retry succeeds
  const { result } = renderHook(() => useGitConnections());
  await waitFor(() => expect(result.current.loading).toBe(false), { timeout: 3000 });
  expect(result.current.githubConnected).toBe(true);
});

test('prefetch warms the cache so a later consumer is connected WITHOUT loading', async () => {
  await act(async () => { await prefetchGitConnections(authFetchMock); });
  const { result } = renderHook(() => useGitConnections());
  // cache is warm → no loading flash, immediately connected
  await waitFor(() => expect(result.current.loading).toBe(false));
  expect(result.current.githubConnected).toBe(true);
});

test('a genuinely disconnected user reads not-connected after loading', async () => {
  ghAccounts = [];
  glAccounts = [];
  const { result } = renderHook(() => useGitConnections());
  await waitFor(() => expect(result.current.loading).toBe(false));
  expect(result.current.anyConnected).toBe(false);
});

test('refresh re-checks after a connect (cache invalidated)', async () => {
  ghAccounts = [];
  const { result } = renderHook(() => useGitConnections());
  await waitFor(() => expect(result.current.loading).toBe(false));
  expect(result.current.anyConnected).toBe(false);
  // user connects in another tab; invalidate + refresh
  ghAccounts = [{ id: 'acc-1', username: 'truehannan' }];
  invalidateGitConnectionsCache();
  act(() => { result.current.refresh(); });
  await waitFor(() => expect(result.current.githubConnected).toBe(true));
});
