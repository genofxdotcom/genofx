/**
 * HomePage: the workspace overview. The first screen is what you run, what it costs and what needs attention.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { HugeiconsIcon } from '@hugeicons/react';
import { CodeIcon as Code2, GlobalIcon as Globe, Rocket01Icon as Rocket, Wallet01Icon as Wallet, ArrowRight01Icon as ArrowRight } from '@hugeicons/core-free-icons';
import { useAuthFetch } from '@/hooks/useAuthFetch';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { StatCard } from '@/components/StatCard';
import { PageHeader, ResourceList, ResourceRow, SectionLabel } from '@/components/services/ResourceList';
import { StatusBadge } from '@/components/services/StatusBadge';
import { ConnectAgent } from '@/components/home/ConnectAgent';
import { MarketplaceStrip } from '@/components/home/MarketplaceStrip';
import { McpCliPill } from '@/components/McpCliPill';
import { SectionGuard, asArray } from '@/components/SectionGuard';

type Item = { id: string; name: string; status: string; kind: 'function' | 'site' | 'app'; href: string };

export default function HomePage() {
  const authFetch = useAuthFetch();
  const navigate = useNavigate();
  const [items, setItems] = useState<Item[] | null>(null);
  const [balanceUsd, setBalanceUsd] = useState<string | null>(null);
  const [week, setWeek] = useState<{ date: string; value: number }[]>([]);

  const load = useCallback(async () => {
    const get = (u: string) => authFetch(u).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    const [fn, sites, apps, credits, usage] = await Promise.all([
      get('/api/functions'), get('/api/pages/sites'), get('/api/hosting/apps'), get('/api/billing/credits'), get('/api/dashboard/usage-chart'),
    ]);
    const list: Item[] = [
      ...asArray(fn?.functions).map((f) => ({ id: f.id, name: f.name, status: f.status, kind: 'function' as const, href: `/functions/${f.id}` })),
      ...asArray(sites?.sites).map((s) => ({ id: s.id, name: s.name, status: s.status, kind: 'site' as const, href: `/pages` })),
      ...asArray(apps?.apps).map((a) => ({ id: a.id, name: a.name, status: a.status, kind: 'app' as const, href: `/hosting` })),
    ];
    setItems(list);
    setBalanceUsd(credits?.balance_usd ?? null);
    setWeek(asArray(usage?.chart));
  }, [authFetch]);

  useEffect(() => { load(); }, [load]);

  const stats = useMemo(() => {
    const all = items || [];
    const fns = all.filter((i) => i.kind === 'function');
    return {
      functionsActive: fns.filter((f) => f.status === 'active').length,
      functionsTotal: fns.length,
      sitesLive: all.filter((i) => i.kind === 'site' && i.status === 'live').length,
      appsRunning: all.filter((i) => i.kind === 'app' && i.status === 'running').length,
      attention: all.filter((i) => ['error', 'deploy_failed', 'failed', 'stopped', 'crashed'].includes(i.status)),
      weekSpend: week.reduce((s, d) => s + Number(d.value || 0), 0),
    };
  }, [items, week]);

  const maxDay = Math.max(0.01, ...week.map((d) => Number(d.value || 0)));

  return (
    <div className="relative isolate min-h-full">
      <div className="relative z-10 mx-auto flex w-full max-w-5xl flex-col gap-8 px-6 pb-16 pt-6">
        <div className="flex justify-center">
          <McpCliPill />
        </div>

        <section className="grid gap-2">
          <h1 className="text-2xl font-semibold">Home</h1>
          <p className="max-w-2xl text-sm text-muted-foreground">Deploy a repository, run a function, or open an app below. Your apps, data and sites stay in one place.</p>
        </section>

        <SectionGuard name="connect"><ConnectAgent /></SectionGuard>

        <SectionGuard name="marketplace"><MarketplaceStrip /></SectionGuard>

        <section aria-label="Your services" className="grid gap-8">
          <PageHeader title="Your services" subtitle="What you run, what it costs, and what needs attention." />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label="Credit balance" value={balanceUsd === null ? '—' : `$${balanceUsd}`} icon={Wallet} color="text-foreground" />
        <StatCard label="Functions live" value={stats.functionsActive} sub={`of ${stats.functionsTotal}`} icon={Code2} />
        <StatCard label="Sites live" value={stats.sitesLive} icon={Globe} />
        <StatCard label="Apps running" value={stats.appsRunning} icon={Rocket} />
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
        <section aria-label="Last seven days of spend" className="grid gap-3 rounded-xl bg-card p-5 ring-1 ring-border/60">
          <div className="flex items-baseline justify-between">
            <h2 className="text-sm font-medium">Spend, last 7 days</h2>
            <span className="text-sm text-muted-foreground">${stats.weekSpend.toFixed(2)} total</span>
          </div>
          {week.length === 0 ? (
            <Skeleton className="h-28 w-full" />
          ) : (
            <div className="flex h-28 items-end gap-2" role="img" aria-label="Daily spend bars">
              {week.map((d) => (
                <div key={d.date} className="flex flex-1 flex-col items-center gap-1">
                  <div title={`$${Number(d.value).toFixed(2)}`} className="w-full rounded-t bg-foreground/30" style={{ height: `${(Number(d.value) / maxDay) * 100}%`, minHeight: 2 }} />
                  <span className="text-xs text-muted-foreground">{d.date}</span>
                </div>
              ))}
            </div>
          )}
        </section>

        <div className="flex flex-wrap gap-2 text-xs">
          <Link to="/functions" className="rounded-md bg-muted/50 px-2.5 py-1.5 text-foreground/80 ring-1 ring-border/60 hover:bg-muted">New function</Link>
          <Link to="/pages" className="rounded-md bg-muted/50 px-2.5 py-1.5 text-foreground/80 ring-1 ring-border/60 hover:bg-muted">Publish a site</Link>
          <Link to="/hosting" className="rounded-md bg-muted/50 px-2.5 py-1.5 text-foreground/80 ring-1 ring-border/60 hover:bg-muted">Deploy an app</Link>
        </div>
      </div>

      <SectionLabel>Needs attention</SectionLabel>
      {items === null ? (
        <Skeleton className="h-14 w-full" />
      ) : stats.attention.length === 0 ? (
        <p className="rounded-xl bg-card px-4 py-3 text-sm text-muted-foreground ring-1 ring-border/60">Nothing is failing right now.</p>
      ) : (
        <ResourceList>
          {stats.attention.map((i) => (
            <ResourceRow
              key={`${i.kind}-${i.id}`}
              icon={i.kind === 'function' ? Code2 : i.kind === 'site' ? Globe : Rocket}
              title={i.name}
              meta={i.kind === 'function' ? 'Function' : i.kind === 'site' ? 'Site' : 'App'}
              trailing={<StatusBadge status={i.status} />}
              onOpen={() => navigate(i.href)}
            />
          ))}
        </ResourceList>
      )}
        </section>
      </div>
    </div>
  );
}
