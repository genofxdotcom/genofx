import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react';

// ── jsdom gaps ──
(window as any).IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} };
(window as any).ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
window.HTMLElement.prototype.scrollIntoView = function () {};
window.matchMedia = window.matchMedia || ((q: string) => ({ matches: false, media: q, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent() { return false; } }) as any);

// ── mocks ──
jest.mock('@/config/env', () => ({ __esModule: true, default: { API_BASE: 'https://api.genofx.com' } }));
let conn: any;
jest.mock('@/hooks/useGitConnections', () => ({
  useGitConnections: () => conn,
  invalidateGitConnectionsCache: jest.fn(),
}));

type Handler = (url: URL, signal?: AbortSignal) => Promise<{ status: number; body: any }>;
let handler: Handler;
const requests: URL[] = [];
jest.mock('@/hooks/useAuthFetch', () => ({
  useAuthFetch: () => async (path: string, opts: any = {}) => {
    const url = new URL(path, 'https://api.genofx.com'); requests.push(url);
    const r = await handler(url, opts.signal);
    return { ok: r.status >= 200 && r.status < 300, status: r.status, json: async () => r.body } as any;
  },
}));

import { RepoBrowser, repoKey } from '@/components/git/RepoBrowser';
import { MultiRepoSelector } from '@/components/services/MultiRepoSelector';
import { invalidateGitReposCache } from '@/hooks/useGitRepos';

const mkRepos = (n: number) => Array.from({ length: n }, (_, i) => ({
  id: String(i + 1), provider: 'github', full_name: `acme/repo-${i + 1}`, name: `repo-${i + 1}`, owner: 'acme', private: i % 3 === 0, fork: false, archived: false,
  default_branch: 'main', html_url: `https://github.com/acme/repo-${i + 1}`, clone_url: `https://github.com/acme/repo-${i + 1}.git`, language: i % 2 ? 'TypeScript' : null,
  updated_at: '2026-01-01T00:00:00Z', description: i === 77 ? 'the billing service' : '',
}));
const ALL = mkRepos(130);
const server = (all = ALL): Handler => async (u) => {
  const q = (u.searchParams.get('q') || '').toLowerCase(); const off = +(u.searchParams.get('offset') || 0); const lim = +(u.searchParams.get('limit') || 50);
  const toks = q.split(/[\s/]+/).filter(Boolean);
  const m = all.filter((r) => toks.every((t) => (r.full_name + ' ' + r.description).toLowerCase().includes(t)));
  return { status: 200, body: { provider: 'github', total: all.length, matched: m.length, offset: off, limit: lim, has_more: off + lim < m.length, repos: m.slice(off, off + lim), partial: false, truncated: false, sso_partial: false, stale: false, auth_kind: 'oauth', installations: null, no_installation: false, manage_url: 'https://github.com/settings/installations' } };
};
const connected = (extra: any = {}) => ({ github: [{ id: 'acc-1', username: 'octo', is_default: true }], gitlab: [], loading: false, githubConnected: true, gitlabConnected: false, anyConnected: true, refresh: jest.fn(), ...extra });

beforeEach(() => {
  requests.length = 0; invalidateGitReposCache(); handler = server(); conn = connected();
  localStorage.setItem('genofx:token', 'x.' + btoa(JSON.stringify({ sub: 'user-1' })) + '.y');
  window.history.replaceState({}, '', '/hosting?tab=new');
});

const renderBrowser = (over: any = {}) => {
  const onToggle = jest.fn();
  const utils = render(<RepoBrowser mode="multi" selectedKeys={new Set<string>()} onToggle={onToggle} {...over} />);
  return { onToggle, ...utils };
};

test('first open shows the first page immediately with an accurate count (no click-away-and-back needed)', async () => {
  renderBrowser();
  await screen.findByText('repo-1');
  expect(screen.getAllByRole('option')).toHaveLength(50);
  expect(screen.getByText(/50 of 130 repositories/)).toBeTruthy();
  expect(screen.getByPlaceholderText(/Search 130 repositories/)).toBeTruthy();
});

test('search reaches repos that are NOT on screen (server searches the full index)', async () => {
  renderBrowser();
  await screen.findByText('repo-1');
  expect(screen.queryByText('repo-129')).toBeNull();                       // beyond the first 50
  fireEvent.change(screen.getByRole('combobox'), { target: { value: 'repo-129' } });
  await screen.findByText('repo-129');
  expect(requests.some((r) => r.searchParams.get('q') === 'repo-129')).toBe(true);
  expect(screen.getByText(/1 match/)).toBeTruthy();
});

test('search also matches the description, and says exactly what it searched when nothing matches', async () => {
  renderBrowser();
  await screen.findByText('repo-1');
  fireEvent.change(screen.getByRole('combobox'), { target: { value: 'billing' } });
  await screen.findByText('repo-78');
  fireEvent.change(screen.getByRole('combobox'), { target: { value: 'zzz-nope' } });
  await screen.findByText(/No repository matches “zzz-nope”/);
  expect(screen.getByText(/Searched all 130 repositories/)).toBeTruthy();
});

test('"Load more" appends the next page (offset advances, no duplicates)', async () => {
  renderBrowser();
  await screen.findByText('repo-1');
  fireEvent.click(screen.getByText('Load more'));
  await waitFor(() => expect(screen.getAllByRole('option')).toHaveLength(100));
  expect(requests.some((r) => r.searchParams.get('offset') === '50')).toBe(true);
  expect(new Set(screen.getAllByRole('option').map((o) => o.textContent)).size).toBe(100);
});

test('out-of-order responses: a slow OLD query can never overwrite the newer one', async () => {
  handler = async (u) => { const r = await server()(u); if (u.searchParams.get('q') === 'repo-1') await new Promise((res) => setTimeout(res, 700)); return r; };  // "repo-1" answers late
  renderBrowser();
  await screen.findByText('repo-1');
  const box = screen.getByRole('combobox');
  fireEvent.change(box, { target: { value: 'repo-1' } });
  await waitFor(() => expect(requests.some((r) => r.searchParams.get('q') === 'repo-1')).toBe(true), { timeout: 2000 });
  fireEvent.change(box, { target: { value: 'repo-130' } });
  await screen.findByText('repo-130');
  await act(async () => { await new Promise((r) => setTimeout(r, 900)); });     // let the stale reply land
  expect(screen.getAllByRole('option')).toHaveLength(1);
  expect(screen.getByText('repo-130')).toBeTruthy();
});

test('expired token => explicit Reconnect state (NOT an empty list) that returns the user to this page', async () => {
  handler = async () => ({ status: 424, body: { error: 'GitHub session expired — reconnect your account', code: 'reconnect_required' } });
  renderBrowser();
  await screen.findByText(/GitHub needs to be reconnected/);
  expect(screen.queryByText(/No repositor/)).toBeNull();                    // never the misleading "empty" message
  const href = (screen.getByRole('link', { name: /Reconnect GitHub/ }) as HTMLAnchorElement).href;
  expect(href).toContain('/api/github/auth');
  expect(decodeURIComponent(href)).toContain('return_to=/hosting?tab=new');
  expect(href).toContain('user_id=user-1');
});

test('network failure => error with Try again; retry recovers', async () => {
  let fail = true;
  handler = async (u) => (fail ? { status: 0, body: {} } : server()(u));
  renderBrowser();
  await screen.findByText(/Couldn’t load repositories/);
  fail = false;
  fireEvent.click(screen.getByRole('button', { name: /Try again/ }));
  await screen.findByText('repo-1');
});

test('GitHub App installed nowhere => explains it and links to install (not a mystery empty list)', async () => {
  handler = async () => ({ status: 200, body: { total: 0, matched: 0, has_more: false, repos: [], no_installation: true, auth_kind: 'app', manage_url: 'https://github.com/settings/installations', installations: [] } });
  renderBrowser();
  await screen.findByText(/GitHub App isn’t installed yet/);
  expect((screen.getByRole('link', { name: /Install or manage app/ }) as HTMLAnchorElement).href).toBe('https://github.com/settings/installations');
});

test('partial / SSO results are DISCLOSED, never silent', async () => {
  handler = async (u) => { const r = await server()(u); return { status: 200, body: { ...r.body, partial: true, sso_partial: true, auth_kind: 'app', installations: [{ id: 1, account: 'acme', selection: 'selected', repo_count: 130 }] } }; };
  renderBrowser();
  await screen.findByText('repo-1');
  expect(screen.getByText(/list is incomplete/)).toBeTruthy();
  expect(screen.getByText(/hidden by SSO or app restrictions/)).toBeTruthy();
  expect(screen.getByText(/Missing a repository\?/)).toBeTruthy();
});

test('GitHub App with ZERO repos selected: the user\'s repos are still listed; private ones are marked and one notice explains how to fix it', async () => {
  const priv = mkRepos(4).map((r, i) => ({ ...r, private: i < 2, app_access: false }));
  handler = async () => ({ status: 200, body: { total: 4, matched: 4, has_more: false, repos: priv, auth_kind: 'app', private_without_access: 2, app_access_count: 0, no_installation: false, manage_url: 'https://github.com/settings/installations', installations: [{ id: 9, account: 'truehannan', selection: 'selected', repo_count: 0, configure_url: 'https://github.com/settings/installations/9' }] } });
  renderBrowser();
  await screen.findByText('repo-1');
  expect(screen.getAllByRole('option')).toHaveLength(4);                                  // NOT "zero repositories"
  expect(screen.getAllByText('needs access')).toHaveLength(2);                           // only the private ones
  expect(screen.getByText(/2 private repositories aren’t shared with the GenofX app/)).toBeTruthy();
  expect((screen.getByRole('link', { name: /Grant access/ }) as HTMLAnchorElement).href).toBe('https://github.com/settings/installations/9');
});

test('app not installed at all but repos are visible: list shown + gentle install notice (not a dead-end state card)', async () => {
  handler = async () => ({ status: 200, body: { total: 3, matched: 3, has_more: false, repos: mkRepos(3), auth_kind: 'app', no_installation: true, private_without_access: 0, manage_url: 'https://github.com/settings/installations', installations: [] } });
  renderBrowser();
  await screen.findByText('repo-1');
  expect(screen.getAllByRole('option')).toHaveLength(3);
  expect(screen.getByText(/isn’t installed, so private repositories can’t be deployed/)).toBeTruthy();
});

test('nothing connected => connect CTAs for both providers', async () => {
  conn = connected({ github: [], githubConnected: false, anyConnected: false });
  renderBrowser();
  expect(screen.getByRole('link', { name: /Connect GitHub/ })).toBeTruthy();
  expect(screen.getByRole('link', { name: /Connect GitLab/ })).toBeTruthy();
  expect(requests).toHaveLength(0);                                          // and no pointless API calls
});

test('selection: click toggles via onToggle with the account id; keyboard Enter works; aria-selected reflects state', async () => {
  const { onToggle, rerender } = renderBrowser();
  await screen.findByText('repo-1');
  fireEvent.click(screen.getAllByRole('option')[2]);
  expect(onToggle).toHaveBeenCalledWith(expect.objectContaining({ full_name: 'acme/repo-3' }), 'acc-1');
  fireEvent.keyDown(screen.getByRole('combobox'), { key: 'ArrowDown' });
  fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Enter' });
  expect(onToggle).toHaveBeenLastCalledWith(expect.objectContaining({ full_name: 'acme/repo-2' }), 'acc-1');
  rerender(<RepoBrowser mode="multi" selectedKeys={new Set([repoKey({ provider: 'github', full_name: 'acme/repo-3' })])} onToggle={onToggle} />);
  expect(screen.getAllByRole('option')[2].getAttribute('aria-selected')).toBe('true');
  expect(screen.getAllByRole('option')[0].getAttribute('aria-selected')).toBe('false');
});

test('reopening is instant (stale-while-revalidate) — the cached list shows with no skeleton', async () => {
  const first = renderBrowser();
  await screen.findByText('repo-1');
  first.unmount();
  renderBrowser();
  expect(screen.getByText('repo-1')).toBeTruthy();                           // synchronously, before any network
});

test('MultiRepoSelector (single): picking a repo calls onSelect with a full RepoOption and closes', async () => {
  const onSelect = jest.fn();
  render(<MultiRepoSelector onSelect={onSelect} />);
  fireEvent.click(screen.getByRole('button', { name: /Select repository/ }));
  const opt = await screen.findByText('repo-5');
  fireEvent.click(opt);
  expect(onSelect).toHaveBeenCalledWith(expect.objectContaining({ full_name: 'acme/repo-5', provider: 'github', account_id: 'acc-1', clone_url: 'https://github.com/acme/repo-5.git' }));
  await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
});
