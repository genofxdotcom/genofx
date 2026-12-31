/**
 * RepoBrowser — the ONE repository picker (replaces the duplicated logic in RepoAttachDialog and
 * MultiRepoSelector). Account tabs · server-side search over the full index · infinite scroll · explicit,
 * actionable states (never a silent empty list).
 *
 * Used inside a Dialog (AI agent chatbot "Add repositories") and a Popover (Hosting / Pages / Functions).
 */
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  GithubIcon, GitlabIcon, LockIcon, Search01Icon, Loading03Icon, RefreshIcon, Cancel01Icon, LinkSquare01Icon,
  AlertCircleIcon, GitForkIcon, Archive01Icon, Tick02Icon,
} from '@hugeicons/core-free-icons';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useGitConnections, invalidateGitConnectionsCache } from '@/hooks/useGitConnections';
import { useGitRepos, invalidateGitReposCache, type GitRepo } from '@/hooks/useGitRepos';
import { gitConnectUrl, type GitProvider } from '@/lib/gitConnect';

export const repoKey = (r: { provider: GitProvider; full_name: string }) => `${r.provider}:${r.full_name}`;
const LABEL: Record<GitProvider, string> = { github: 'GitHub', gitlab: 'GitLab' };

export interface RepoBrowserProps {
  mode: 'single' | 'multi';
  selectedKeys: ReadonlySet<string>;
  onToggle: (repo: GitRepo, accountId: string) => void;
  autoFocus?: boolean;
  listMaxHeight?: number;
}

export function RepoBrowser({ mode, selectedKeys, onToggle, autoFocus, listMaxHeight = 300 }: RepoBrowserProps) {
  const uid = useId();
  const listId = `${uid}-list`;
  const { github, gitlab, loading: connLoading, refresh: refreshConnections } = useGitConnections();

  const accounts = useMemo(() => [
    ...github.map((a) => ({ ...a, provider: 'github' as GitProvider })),
    ...gitlab.map((a) => ({ ...a, provider: 'gitlab' as GitProvider })),
  ], [github, gitlab]);

  // The active account is DERIVED during render (explicit pick → default → first), never waiting on an effect —
  // otherwise the first render after connections load has no account and crashes / flashes empty.
  const [pickedId, setAccountId] = useState('');
  const account = accounts.find((a) => a.id === pickedId) || accounts.find((a) => a.is_default) || accounts[0] || null;
  const accountId = account?.id || '';

  // Returning from the provider's OAuth screen (?github=connected): drop every cache so fresh data shows.
  useEffect(() => {
    if (/[?&](github|gitlab)=connected/.test(window.location.search)) {
      invalidateGitConnectionsCache(); invalidateGitReposCache(); refreshConnections();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [query, setQuery] = useState('');
  const { repos, meta, hasMore, status, error, loadingMore, searching, loadMore, retry, refresh } = useGitRepos({
    provider: account?.provider ?? null, accountId: account?.id ?? null, query, enabled: !!account,
  });

  // ── keyboard + scroll ──
  const inputRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);
  useEffect(() => { setActive(0); }, [account?.id, query]);
  useEffect(() => { if (autoFocus) { const t = setTimeout(() => inputRef.current?.focus(), 60); return () => clearTimeout(t); } }, [autoFocus]);
  useEffect(() => { document.getElementById(`${uid}-opt-${active}`)?.scrollIntoView({ block: 'nearest' }); }, [active, uid]);

  useEffect(() => {                                         // infinite scroll
    const el = sentinelRef.current; const root = scrollRef.current;
    if (!el || !root || !hasMore) return;
    const io = new IntersectionObserver((e) => { if (e[0].isIntersecting) loadMore(); }, { root, rootMargin: '120px' });
    io.observe(el);
    return () => io.disconnect();
  }, [hasMore, loadMore, repos.length]);

  const toggle = useCallback((r: GitRepo) => { if (account) onToggle(r, account.id); }, [account, onToggle]);
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((i) => Math.min(i + 1, repos.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => Math.max(i - 1, 0)); }
    else if (e.key === 'Enter' && repos[active]) { e.preventDefault(); toggle(repos[active]); }
  };

  // ───────────────────────────── states ─────────────────────────────
  if (connLoading && !accounts.length) return <ListSkeleton rows={5} />;

  if (!accounts.length) {
    return (
      <StateCard icon={AlertCircleIcon} tone="muted" title="Connect a Git provider" body="Connect GitHub or GitLab to pick repositories. You’ll come straight back here.">
        {(['github', 'gitlab'] as GitProvider[]).map((p) => (
          <a key={p} href={gitConnectUrl(p)}>
            <Button size="sm" variant="outline" className="gap-1.5"><HugeiconsIcon icon={p === 'github' ? GithubIcon : GitlabIcon} className="h-4 w-4" /> Connect {LABEL[p]}</Button>
          </a>
        ))}
      </StateCard>
    );
  }

  const provider = account!.provider;
  const needsReconnect = status === 'error' && (error?.code === 'reconnect_required' || error?.code === 'not_connected');

  return (
    // min-w-0 + w-full: inside a grid/flex parent (Dialog, Popover) the browser must never grow to its longest repo
    // name - that pushed the list out of the popup on the right. truncate only works once the parent may shrink.
    <div className="flex flex-col gap-2.5 min-w-0 w-full">
      {/* Accounts */}
      <div className="flex items-center gap-1.5 overflow-x-auto min-w-0" role="tablist" aria-label="Git accounts">
        {accounts.map((a) => {
          const on = a.id === accountId;
          return (
            <button key={a.id} type="button" role="tab" aria-selected={on} onClick={() => setAccountId(a.id)}
              className={`shrink-0 inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-[12px] ring-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 ${on ? 'bg-accent/10 ring-accent/40 text-foreground' : 'ring-border/60 text-muted-foreground hover:text-foreground hover:bg-muted/30'}`}>
              <HugeiconsIcon icon={a.provider === 'github' ? GithubIcon : GitlabIcon} className="h-3.5 w-3.5" />
              <span className="font-medium">@{a.username}</span>
            </button>
          );
        })}
        <button type="button" onClick={refresh} title="Reload repositories" aria-label="Reload repositories"
          className="ml-auto shrink-0 inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60">
          <HugeiconsIcon icon={RefreshIcon} className={`h-3.5 w-3.5 ${status === 'loading' ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {/* App access warning — a GitHub App installation with 0 selected repos hides ALL your private
          repos from the picker (public ones still list). This is the #1 "my repo isn't found" cause:
          not repo-specific access, INSTALLATION access. The link goes straight to GitHub's config. */}
      {meta.installations?.some((inst: any) => inst.selection === 'selected' && inst.repo_count === 0) && (
        <div className="rounded-lg ring-1 ring-amber-500/30 bg-amber-500/[0.08] px-3 py-2.5 text-xs leading-relaxed">
          <span className="font-medium text-amber-500">Some of your repositories may be hidden.</span>{' '}
          The GenofX GitHub App currently has access to 0 repositories — private repos (including org repos) won't appear above.
          {' '}
          {(meta.installations || []).filter((i: any) => i.selection === 'selected' && i.repo_count === 0 && i.configure_url).map((inst: any) => (
            <a key={inst.id} href={inst.configure_url} target="_blank" rel="noopener" className="text-foreground/80 hover:underline font-medium">
              Grant access on GitHub (@{inst.account}) →
            </a>
          ))}
        </div>
      )}

      {/* Search */}
      {!needsReconnect && (
        <div className="relative">
          <HugeiconsIcon icon={Search01Icon} className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input ref={inputRef} value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={onKeyDown}
            role="combobox" aria-expanded="true" aria-controls={listId} aria-autocomplete="list" aria-activedescendant={repos[active] ? `${uid}-opt-${active}` : undefined}
            aria-label="Search repositories" autoComplete="off" spellCheck={false}
            placeholder={meta.total ? `Search ${meta.total.toLocaleString()} repositories…` : 'Search repositories…'}
            className="h-9 w-full rounded-lg bg-background/60 pl-8 pr-8 text-[13px] ring-1 ring-border/60 outline-none placeholder:text-muted-foreground/70 focus:ring-2 focus:ring-accent/50" />
          <div className="absolute right-2 top-1/2 -translate-y-1/2">
            {searching || (status === 'loading' && repos.length > 0)
              ? <HugeiconsIcon icon={Loading03Icon} className="h-3.5 w-3.5 animate-spin text-muted-foreground" />
              : query && <button type="button" aria-label="Clear search" onClick={() => { setQuery(''); inputRef.current?.focus(); }} className="rounded p-0.5 text-muted-foreground hover:text-foreground"><HugeiconsIcon icon={Cancel01Icon} className="h-3.5 w-3.5" /></button>}
          </div>
        </div>
      )}

      {/* Body */}
      {status === 'loading' && !repos.length ? <ListSkeleton rows={6} /> :
       needsReconnect ? (
        <StateCard icon={AlertCircleIcon} tone="warn" title={`${LABEL[provider]} needs to be reconnected`} body="Your connection expired, so we can’t read your repositories. Reconnect and you’ll return right here.">
          <a href={gitConnectUrl(provider)}><Button size="sm" className="gap-1.5"><HugeiconsIcon icon={provider === 'github' ? GithubIcon : GitlabIcon} className="h-4 w-4" /> Reconnect {LABEL[provider]}</Button></a>
        </StateCard>
       ) : status === 'error' ? (
        <StateCard icon={AlertCircleIcon} tone="warn" title={error?.code === 'rate_limited' ? `${LABEL[provider]} is rate-limiting requests` : 'Couldn’t load repositories'}
          body={error?.code === 'rate_limited' && error.retryAfter ? `Try again in about ${Math.ceil(error.retryAfter / 60)} min.` : (error?.message || 'Something went wrong.')}>
          <Button size="sm" variant="outline" onClick={retry} className="gap-1.5"><HugeiconsIcon icon={RefreshIcon} className="h-3.5 w-3.5" /> Try again</Button>
        </StateCard>
       ) : meta.no_installation && repos.length === 0 ? (
        <StateCard icon={AlertCircleIcon} tone="warn" title="The GenofX GitHub App isn’t installed yet" body="GitHub only shares repositories with apps you install. Install it and choose which repositories GenofX can see.">
          {meta.manage_url && <a href={meta.manage_url} target="_blank" rel="noopener noreferrer"><Button size="sm" className="gap-1.5">Install or manage app <HugeiconsIcon icon={LinkSquare01Icon} className="h-3.5 w-3.5" /></Button></a>}
          <Button size="sm" variant="outline" onClick={refresh}>I’ve installed it</Button>
        </StateCard>
       ) : repos.length === 0 ? (
        <StateCard icon={Search01Icon} tone="muted" title={query ? `No repository matches “${query.trim()}”` : `No repositories in @${account!.username}`}
          body={query ? `Searched all ${meta.total.toLocaleString()} repositories by name, owner and description.` : 'Nothing to show for this account yet.'} />
       ) : (
        <div ref={scrollRef} id={listId} role="listbox" aria-multiselectable={mode === 'multi'} aria-label="Repositories"
          className="overflow-y-auto rounded-lg ring-1 ring-border/50 bg-card/20 p-1" style={{ maxHeight: listMaxHeight }}>
          {repos.map((r, i) => {
            const sel = selectedKeys.has(repoKey(r));
            return (
              <div key={r.id} id={`${uid}-opt-${i}`} role="option" aria-selected={sel} onClick={() => toggle(r)} onMouseMove={() => active !== i && setActive(i)}
                className={`flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 ${sel ? 'bg-accent/10' : active === i ? 'bg-muted/40' : 'hover:bg-muted/30'}`}>
                <span className={`flex h-4 w-4 shrink-0 items-center justify-center ring-1 ${mode === 'multi' ? 'rounded' : 'rounded-full'} ${sel ? 'bg-accent text-accent-foreground ring-accent' : 'ring-border'}`}>
                  {sel && <HugeiconsIcon icon={Tick02Icon} className="h-3 w-3" />}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] leading-5"><span className="text-muted-foreground">{r.owner || r.full_name.split('/')[0]}/</span><span className="font-medium">{r.name}</span></p>
                  {r.description && <p className="truncate text-[11px] text-muted-foreground">{r.description}</p>}
                </div>
                <div className="flex shrink-0 items-center gap-2 text-[11px] text-muted-foreground">
                  {r.language && <span className="hidden items-center gap-1 sm:inline-flex"><i className="h-2 w-2 rounded-full" style={{ background: langColor(r.language) }} />{r.language}</span>}
                  {r.fork && <HugeiconsIcon icon={GitForkIcon} className="h-3 w-3" aria-label="Fork" />}
                  {r.archived && <HugeiconsIcon icon={Archive01Icon} className="h-3 w-3" aria-label="Archived" />}
                  {r.private && <HugeiconsIcon icon={LockIcon} className="h-3 w-3" aria-label="Private" />}
                  {r.private && r.app_access === false && <span title="GenofX can’t read this private repository yet — grant access to deploy it" className="rounded px-1 py-px text-[10px] font-medium text-amber-400 ring-1 ring-amber-500/30">needs access</span>}
                  <span className="min-w-[3.75rem] whitespace-nowrap text-right tabular-nums">{timeAgo(r.updated_at)}</span>
                </div>
              </div>
            );
          })}
          {hasMore && (
            <div ref={sentinelRef} className="flex justify-center py-2">
              <button type="button" onClick={loadMore} disabled={loadingMore} className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[11px] text-muted-foreground hover:text-foreground">
                {loadingMore && <HugeiconsIcon icon={Loading03Icon} className="h-3 w-3 animate-spin" />} {loadingMore ? 'Loading…' : 'Load more'}
              </button>
            </div>
          )}
        </div>
       )}

      {/* Footer: counts + honest notices */}
      {status === 'ready' && !(meta.no_installation && repos.length === 0) && (
        <div className="space-y-1 text-[11px] text-muted-foreground">
          <p aria-live="polite">
            {repos.length.toLocaleString()} of {meta.matched.toLocaleString()} {query ? `match${meta.matched === 1 ? '' : 'es'} · ${meta.total.toLocaleString()} total` : 'repositories'}
          </p>
          {meta.partial && <Notice tone="warn">Some repositories couldn’t be loaded, so this list is incomplete. <button className="underline underline-offset-2" onClick={refresh}>Retry</button></Notice>}
          {meta.sso_partial && <Notice tone="warn">Some organization repositories are hidden by SSO or app restrictions. {meta.manage_url && <a className="underline underline-offset-2" href={meta.manage_url} target="_blank" rel="noopener noreferrer">Review access ↗</a>}</Notice>}
          {meta.stale && <Notice tone="muted">Showing a saved list — {LABEL[provider]} couldn’t be reached just now.</Notice>}
          {meta.truncated && <Notice tone="muted">Large account: showing the first 3,000 repositories — use search to find the rest.</Notice>}
          {meta.private_without_access > 0 && (
            <Notice tone="warn">
              {meta.private_without_access} private {meta.private_without_access === 1 ? 'repository isn’t' : 'repositories aren’t'} shared with the GenofX app, so it can’t deploy {meta.private_without_access === 1 ? 'it' : 'them'} yet.{' '}
              <a className="underline underline-offset-2" href={(meta.installations && meta.installations[0] && meta.installations[0].configure_url) || meta.manage_url || '#'} target="_blank" rel="noopener noreferrer">Grant access ↗</a>
            </Notice>
          )}
          {meta.no_installation && repos.length > 0 && (
            <Notice tone="muted">The GenofX GitHub app isn’t installed, so private repositories can’t be deployed. {meta.manage_url && <a className="underline underline-offset-2" href={meta.manage_url} target="_blank" rel="noopener noreferrer">Install it ↗</a>}</Notice>
          )}
          {meta.auth_kind === 'app' && meta.manage_url && (
            <p>Missing a repository? <a className="underline underline-offset-2 hover:text-foreground" href={meta.manage_url} target="_blank" rel="noopener noreferrer">Manage which repos GenofX can access ↗</a></p>
          )}
        </div>
      )}
    </div>
  );
}

// ───────────────────────────── small pieces ─────────────────────────────
function ListSkeleton({ rows }: { rows: number }) {
  return (
    <div className="space-y-1.5 rounded-lg ring-1 ring-border/40 p-1.5" aria-busy="true" aria-label="Loading repositories">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-2.5 px-1.5 py-1">
          <Skeleton className="h-4 w-4 rounded" /><Skeleton className="h-4 flex-1" style={{ maxWidth: `${70 - (i % 3) * 14}%` }} /><Skeleton className="ml-auto h-3 w-10" />
        </div>
      ))}
    </div>
  );
}

function StateCard({ icon, tone, title, body, children }: { icon: any; tone: 'warn' | 'muted'; title: string; body?: string; children?: React.ReactNode }) {
  return (
    <div role="status" className={`flex flex-col items-center gap-2 rounded-lg px-4 py-7 text-center ring-1 ${tone === 'warn' ? 'bg-amber-500/5 ring-amber-500/25' : 'bg-card/20 ring-border/50'}`}>
      <HugeiconsIcon icon={icon} className={`h-5 w-5 ${tone === 'warn' ? 'text-amber-400' : 'text-muted-foreground'}`} />
      <p className="text-[13px] font-semibold">{title}</p>
      {body && <p className="max-w-[320px] text-[12px] text-muted-foreground">{body}</p>}
      {children && <div className="mt-1 flex flex-wrap items-center justify-center gap-2">{children}</div>}
    </div>
  );
}

function Notice({ tone, children }: { tone: 'warn' | 'muted'; children: React.ReactNode }) {
  return <p className={tone === 'warn' ? 'text-amber-400' : ''}>{children}</p>;
}

/** Deterministic hue per language (no randomness) so the same language always has the same dot. */
function langColor(lang: string) {
  let h = 0; for (let i = 0; i < lang.length; i++) h = (h * 31 + lang.charCodeAt(i)) % 360;
  return `hsl(${h} 60% 62%)`;
}

export function timeAgo(iso: string | null | undefined): string {
  if (!iso) return '';
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 3600) return `${Math.max(1, Math.floor(s / 60))}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)}d ago`;
  if (s < 86400 * 365) return `${Math.floor(s / (86400 * 30))}mo ago`;
  return `${Math.floor(s / (86400 * 365))}y ago`;
}
