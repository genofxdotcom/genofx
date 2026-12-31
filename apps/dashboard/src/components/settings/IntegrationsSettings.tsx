/**
 * Git sync — the accounts GenofX reads repositories from and deploys on push.
 *
 * One card per provider (GitHub, GitLab), with its brand icon, the accounts connected to it, and the actions for each:
 * make default, disconnect (two steps), and connect another. Disconnecting also revokes the grant at the provider, so
 * connecting again shows the provider's sign-in page.
 */
import { useEffect, useState } from 'react';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  CheckmarkCircle02Icon as Check, PlusSignIcon as Plus,
  RefreshIcon as RefreshCw, StarIcon as Star, Unlink01Icon as Unlink, GitBranchIcon as Branch,
} from '@hugeicons/core-free-icons';
import { useAuthFetch } from '@/hooks/useAuthFetch';
import { Button } from '@/components/ui/button';
import { GitHubMark, GitLabMark } from '@/components/brand/ProviderMarks';
import { toast } from 'sonner';

type Provider = 'github' | 'gitlab';

interface GitAccount {
  id: string;
  username: string;
  scope: string;
  connected_at: string;
  is_default: boolean;
}

const PROVIDERS: { key: Provider; name: string; icon: any; about: string }[] = [
  { key: 'github', name: 'GitHub', icon: GitHubMark, about: 'Repositories for Pages, Functions and Hosting. Push-to-deploy sets a webhook on the repository.' },
  { key: 'gitlab', name: 'GitLab', icon: GitLabMark, about: 'Repositories for Pages and Functions. Push-to-deploy sets a project hook (Maintainer access).' },
];

function currentUserId(): string {
  const token = localStorage.getItem('genofx:token');
  try { return JSON.parse(atob(token?.split('.')[1] || '')).sub || ''; }
  catch { return localStorage.getItem('genofx:userId') || ''; }
}

const scopeLabel = (scope: string) => {
  const s = (scope || '').toLowerCase();
  if (s.includes('api') || s.includes('repo')) return 'Read and write repositories';
  if (s.includes('read_repository') || s.includes('read')) return 'Read repositories';
  return scope || 'Repositories';
};

export function IntegrationsSettings() {
  const authFetch = useAuthFetch();
  const [accounts, setAccounts] = useState<Record<Provider, GitAccount[]>>({ github: [], gitlab: [] });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = async () => {
    setRefreshing(true);
    for (const p of PROVIDERS) {
      try {
        const res = await authFetch(`/api/${p.key}/accounts`);
        if (res.ok) { const data = await res.json(); setAccounts(prev => ({ ...prev, [p.key]: data.accounts || [] })); }
      } catch {}
    }
    setLoading(false);
    setRefreshing(false);
  };

  useEffect(() => { load(); }, []);

  const connect = (provider: Provider) => {
    const base = import.meta.env.VITE_API_URL || 'https://api.genofx.com';
    window.location.href = `${base}/api/${provider}/auth?user_id=${currentUserId()}`;
  };

  const makeDefault = async (provider: Provider, id: string) => {
    setBusy(id);
    try {
      const res = await authFetch(`/api/${provider}/${id}/default`, { method: 'POST' });
      if (res.ok) {
        setAccounts(prev => ({ ...prev, [provider]: prev[provider].map(a => ({ ...a, is_default: a.id === id })) }));
        toast.success('Default account updated');
      } else toast.error('Could not change the default account');
    } catch { toast.error('Could not change the default account'); }
    finally { setBusy(null); }
  };

  const disconnect = async (provider: Provider, id: string) => {
    setBusy(id);
    try {
      const res = await authFetch(`/api/${provider}/disconnect?account_id=${id}`, { method: 'DELETE' });
      if (res.ok) {
        setAccounts(prev => ({ ...prev, [provider]: prev[provider].filter(a => a.id !== id) }));
        toast.success('Disconnected. Connecting again shows the sign-in page.');
      } else toast.error('Could not disconnect this account');
    } catch { toast.error('Could not disconnect this account'); }
    finally { setBusy(null); setConfirming(null); }
  };

  const total = accounts.github.length + accounts.gitlab.length;

  if (loading) {
    return <div className="space-y-3">{[1, 2].map(i => <div key={i} className="h-28 rounded-xl bg-muted/40 animate-pulse" />)}</div>;
  }

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-lg font-semibold">Git sync</h2>
          <p className="text-sm text-muted-foreground">
            Connect the accounts that hold your repositories. {total === 0 ? 'None connected yet.' : `${total} account${total === 1 ? '' : 's'} connected.`}
          </p>
        </div>
        <button onClick={load} className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
          <HugeiconsIcon icon={RefreshCw} className={`h-3 w-3 ${refreshing ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {PROVIDERS.map(({ key, name, icon, about }) => {
        const list = accounts[key] || [];
        const connected = list.length > 0;
        return (
          <section key={key} className="rounded-2xl bg-card p-5 ring-1 ring-border/60 space-y-4">
            <header className="flex items-start justify-between gap-4">
              <div className="flex items-start gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-muted/40 ring-1 ring-border/50">
                  {typeof icon === 'function' ? (() => { const P: any = icon; return <P className="h-5 w-5" />; })() : <HugeiconsIcon icon={icon} className="h-5 w-5 text-foreground" />}
                </span>
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-semibold">{name}</h3>
                    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] ${connected ? 'bg-emerald-500/10 text-emerald-500' : 'bg-muted/50 text-muted-foreground'}`}>
                      {connected && <HugeiconsIcon icon={Check} className="h-3 w-3" />}
                      {connected ? `${list.length} connected` : 'Not connected'}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground">{about}</p>
                </div>
              </div>
              <Button size="sm" variant={connected ? 'outline' : 'default'} onClick={() => connect(key)} className="shrink-0">
                <HugeiconsIcon icon={Plus} className="mr-1.5 h-3.5 w-3.5" />
                {connected ? `Connect another ${name} account` : `Connect ${name}`}
              </Button>
            </header>

            {list.length > 0 && (
              <ul className="divide-y divide-border/50 rounded-xl ring-1 ring-border/50">
                {list.map(account => (
                  <li key={account.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-sm font-medium">{account.username}</span>
                        {account.is_default && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/10 px-2 py-0.5 text-[11px] text-amber-500">
                            <HugeiconsIcon icon={Star} className="h-2.5 w-2.5" /> Default
                          </span>
                        )}
                      </div>
                      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                        <HugeiconsIcon icon={Branch} className="h-3 w-3" />
                        {scopeLabel(account.scope)} · connected {new Date(account.connected_at).toLocaleDateString()}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {!account.is_default && (
                        <Button size="sm" variant="ghost" className="h-8 text-xs" disabled={busy === account.id} onClick={() => makeDefault(key, account.id)}>
                          Make default
                        </Button>
                      )}
                      {confirming === account.id ? (
                        <>
                          <span className="text-xs text-muted-foreground">Revoke GenofX's access to {name}?</span>
                          <Button size="sm" variant="ghost" className="h-8 text-xs" onClick={() => setConfirming(null)}>Keep</Button>
                          <Button size="sm" className="h-8 bg-rose-500 text-xs text-white hover:bg-rose-600" disabled={busy === account.id} onClick={() => disconnect(key, account.id)}>
                            Disconnect
                          </Button>
                        </>
                      ) : (
                        <Button size="sm" variant="ghost" className="h-8 text-xs text-muted-foreground hover:text-rose-500" onClick={() => setConfirming(account.id)}>
                          <HugeiconsIcon icon={Unlink} className="mr-1 h-3 w-3" /> Disconnect
                        </Button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}
