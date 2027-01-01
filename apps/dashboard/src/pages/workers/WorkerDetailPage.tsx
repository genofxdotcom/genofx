/**
 * Worker detail — overview, deployments (build history + logs), bindings (from the repo's wrangler config)
 * and settings (environment variables, rebuild, delete).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import { useAuthFetch } from '@/hooks/useAuthFetch';
import { Button } from '@/components/ui/button';
import { AutoDeployCard } from '@/components/services/AutoDeployCard';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { WorkerStatusBadge, workerFullUrl, repoLabel, timeAgo, type WorkerRow } from '@/components/workers/workerModel';
import { DangerZone } from '@/components/services/ResourceList';
import { SiteFavicon } from '@/components/services/SiteFavicon';
import { HugeiconsIcon } from '@hugeicons/react';
import { Activity01Icon as Activity, Rocket01Icon as Rocket, LinkSquare01Icon as BindIcon, Settings01Icon as Settings } from '@hugeicons/core-free-icons';
import { DetailTabsList, type DetailTabDef } from '@/components/services/DetailTabs';
import { SourceChips } from '@/components/services/SourceChips';
import { StatCard } from '@/components/StatCard';
import { Clock01Icon as Clock } from '@hugeicons/core-free-icons';

type Build = { id: string; status: string; phase?: string | null; created_at?: string; completed_at?: string | null; error?: string | null; commit_sha?: string | null; commit_message?: string | null; commit_author?: string | null; deployed_by?: string | null; trigger_type?: string | null };
const IN_FLIGHT = ['building', 'deploying', 'queued', 'requeued'];

export default function WorkerDetailPage() {
  const { id = '' } = useParams();
  const authFetch = useAuthFetch();
  const navigate = useNavigate();
  const [worker, setWorker] = useState<WorkerRow | null | undefined>(undefined);
  const [params] = useSearchParams();
  const [tab, setTab] = useState(params.get('tab') || 'overview');

  const load = useCallback(async () => {
    try {
      const r = await authFetch(`/api/functions/${id}`);
      if (r.status === 404) { setWorker(null); return; }
      if (!r.ok) throw new Error(`Could not load the function (${r.status})`);
      const d = await r.json();
      setWorker(d.function || d);
    } catch (e: any) {
      toast.error(e.message);
      setWorker((w) => w ?? null);
    }
  }, [authFetch, id]);

  useEffect(() => { load(); }, [load]);

  // While a build is running, refresh the status so the page shows the outcome without a reload.
  const inFlight = !!worker && IN_FLIGHT.includes(worker.status);
  useEffect(() => {
    if (!inFlight) return;
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [inFlight, load]);

  if (worker === undefined) {
    return <div className="mx-auto grid w-full max-w-5xl gap-4 p-6"><Skeleton className="h-8 w-64" /><Skeleton className="h-40 w-full" /></div>;
  }
  if (worker === null) {
    return (
      <div className="mx-auto grid w-full max-w-5xl gap-3 p-6">
        <h1 className="text-xl font-semibold">Function not found</h1>
        <p className="text-sm text-muted-foreground">It may have been deleted.</p>
        <Link className="text-sm underline underline-offset-4" to="/functions">Back to functions</Link>
      </div>
    );
  }

  const url = workerFullUrl(worker);
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 p-6">
      <nav aria-label="Breadcrumb" className="text-sm text-muted-foreground">
        <Link to="/functions" className="underline-offset-4 hover:underline">Functions</Link>
        <span aria-hidden> / </span>
        <span className="text-foreground">{worker.name}</span>
      </nav>

      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="grid gap-1.5">
          <div className="flex items-center gap-3">
            <span className="h-14 w-14 rounded-2xl bg-muted/40 ring-1 ring-border/50 flex items-center justify-center shrink-0"><SiteFavicon src={worker.icon_data} fallback="code" size="xl" /></span>
            <h1 className="text-2xl font-semibold">{worker.name}</h1>
            <WorkerStatusBadge status={worker.status} />
          </div>
          <SourceChips runtime="node" runtimeLabel="Workers runtime" gitUrl={worker.git_url} branch={worker.branch} uploaded={!worker.git_url} />
          {url ? (
            <a href={url} target="_blank" rel="noreferrer" className="font-mono text-[0.9em] text-muted-foreground underline-offset-4 hover:underline">{url.replace(/^https:\/\//, '')}</a>
          ) : (
            <p className="text-sm text-muted-foreground">Not deployed yet</p>
          )}
        </div>
        <RebuildButton id={id} disabled={inFlight} onStarted={load} />
      </header>

      <Tabs value={tab} onValueChange={setTab}>
        <DetailTabsList ariaLabel="Function sections" tabs={FN_TABS} />
        <TabsContent value="overview"><OverviewTab worker={worker} /></TabsContent>
        <TabsContent value="deployments"><DeploymentsTab id={id} active={tab === 'deployments'} inFlight={inFlight} /></TabsContent>
        <TabsContent value="bindings"><BindingsTab worker={worker} /></TabsContent>
        <TabsContent value="invocations"><InvocationsTab id={id} active={tab === 'invocations'} /></TabsContent>
        <TabsContent value="settings"><SettingsTab worker={worker} onSaved={load} onDeleted={() => navigate('/functions')} /></TabsContent>
      </Tabs>
    </div>
  );
}

function RebuildButton({ id, disabled, onStarted }: { id: string; disabled: boolean; onStarted: () => void }) {
  const authFetch = useAuthFetch();
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      const r = await authFetch(`/api/functions/${id}/build`, { method: 'POST' });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || `Rebuild failed (${r.status})`);
      toast.success('Rebuild started');
      onStarted();
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setBusy(false);
    }
  };
  return <Button variant="outline" onClick={run} disabled={disabled || busy}>{busy ? 'Starting…' : 'Rebuild and deploy'}</Button>;
}

// Sections of the function page. Accent colours are per section (tinted tab + underline).
const FN_TABS: DetailTabDef[] = [
  { value: 'overview', label: 'Overview', icon: Activity, accent: '#8B5CF6' },
  { value: 'deployments', label: 'Deployments', icon: Rocket, accent: '#3B82F6' },
  { value: 'invocations', label: 'Invocations', icon: Clock, accent: '#F97316' },
  { value: 'bindings', label: 'Bindings', icon: BindIcon, accent: '#14B8A6' },
  { value: 'settings', label: 'Settings', icon: Settings, accent: '#F59E0B' },
];

/** Invocations: the analytics the Pages detail shows as stat cards, plus the recent calls. */
function InvocationsTab({ id, active }: { id: string; active: boolean }) {
  const authFetch = useAuthFetch();
  const [stats, setStats] = useState<any>(null);
  const [rows, setRows] = useState<any[]>([]);
  useEffect(() => {
    if (!active) return;
    Promise.all([
      authFetch(`/api/functions/${id}/analytics`).then((r) => (r.ok ? r.json() : null)).catch(() => null),
      authFetch(`/api/functions/${id}/invocations?limit=20`).then((r) => (r.ok ? r.json() : null)).catch(() => null),
    ]).then(([a, i]) => { setStats(a); setRows(Array.isArray(i?.invocations) ? i.invocations : Array.isArray(i?.rows) ? i.rows : []); });
  }, [active, id, authFetch]);
  return (
    <div className="grid gap-4 pt-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatCard label="Invocations" value={stats?.invocations ?? 0} icon={Activity} accent="text-orange-500" />
        <StatCard label="Errors" value={stats?.errors ?? 0} icon={Activity} />
        <StatCard label="Average" value={`${stats?.avg_ms ?? 0} ms`} icon={Clock} />
        <StatCard label="Slowest" value={`${stats?.max_ms ?? 0} ms`} icon={Clock} />
      </div>
      <Panel title="Recent invocations">
        {rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">No invocations yet. Invoke the function and its calls appear here.</p>
        ) : (
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs text-muted-foreground"><th className="py-2 font-medium">When</th><th className="py-2 font-medium">Status</th><th className="py-2 font-medium">Duration</th></tr></thead>
            <tbody>
              {rows.map((r: any, i: number) => (
                <tr key={r.id || i} className="border-t border-border/40">
                  <td className="py-2">{timeAgo(r.created_at)}</td>
                  <td className="py-2">{r.status === 'error' ? <span className="text-foreground/80">error{r.error ? ': ' + String(r.error).slice(0, 80) : ''}</span> : (r.response_status || r.status || 'ok')}</td>
                  <td className="py-2 font-mono text-xs">{r.duration_ms != null ? `${r.duration_ms} ms` : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="text-sm text-foreground break-words">{children}</dd>
    </div>
  );
}

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="grid gap-4 rounded-xl bg-card p-5 ring-1 ring-border/60">
      <h2 className="text-base font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function OverviewTab({ worker }: { worker: WorkerRow }) {
  const cfg = worker.wrangler_config || {};
  return (
    <div className="grid gap-4 pt-4">
      {worker.status === 'error' && worker.last_error && (
        <div role="alert" className="rounded-xl bg-red-500/10 p-4 text-sm text-red-300 ring-1 ring-red-500/30">
          <p className="font-medium">The last deployment failed</p>
          <p className="mt-1 whitespace-pre-wrap font-mono text-[0.9em]">{String(worker.last_error).slice(0, 800)}</p>
        </div>
      )}
      <Panel title="Source">
        <dl className="grid gap-4 sm:grid-cols-2">
          <Field label="Repository">{repoLabel(worker)}</Field>
          <Field label="Config file">{cfg.source || 'Not read yet'}</Field>
          <Field label="Entry point">{cfg.main || '—'}</Field>
          <Field label="Compatibility date">{cfg.compatibility_date || '—'}</Field>
          <Field label="Build command">{cfg.build_command || 'Repository default (npm run build)'}</Field>
          <Field label="Static assets">{cfg.assets ? `${cfg.assets.directory} (${cfg.assets.not_found_handling || 'no SPA fallback'})` : 'None'}</Field>
        </dl>
      </Panel>
      <Panel title="Runtime">
        <dl className="grid gap-4 sm:grid-cols-2">
          <Field label="Created">{timeAgo(worker.created_at)}</Field>
          <Field label="Last updated">{timeAgo(worker.updated_at)}</Field>
        </dl>
      </Panel>
    </div>
  );
}

function DeploymentsTab({ id, active, inFlight }: { id: string; active: boolean; inFlight: boolean }) {
  const authFetch = useAuthFetch();
  const [builds, setBuilds] = useState<Build[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [logs, setLogs] = useState<string>('Loading build log…');
  const logRef = useRef<HTMLPreElement | null>(null);

  const loadBuilds = useCallback(async () => {
    try {
      const r = await authFetch(`/api/build/targets/function/${id}`);
      const d = await r.json().catch(() => ({}));
      const list: Build[] = d.builds || [];
      setBuilds(list);
      setSelected((s) => s ?? list[0]?.id ?? null);
    } catch { setBuilds((b) => b ?? []); }
  }, [authFetch, id]);

  useEffect(() => { if (active) loadBuilds(); }, [active, loadBuilds, inFlight]);

  useEffect(() => {
    if (!selected) return;
    let cancelled = false;
    const fetchLogs = async () => {
      const r = await authFetch(`/api/build/builds/${selected}`);
      const d = await r.json().catch(() => ({}));
      const b = d.build || d;
      if (!cancelled) setLogs(String(b.logs || 'No log output.'));
    };
    fetchLogs();
    const t = setInterval(fetchLogs, 4000);
    return () => { cancelled = true; clearInterval(t); };
  }, [selected, authFetch]);

  useEffect(() => { if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight; }, [logs]);

  if (builds === null) return <div className="grid gap-2 pt-4"><Skeleton className="h-12 w-full" /><Skeleton className="h-40 w-full" /></div>;
  if (builds.length === 0) return <p className="pt-6 text-sm text-muted-foreground">No deployments yet. Rebuild to create one.</p>;

  return (
    <div className="grid gap-4 pt-4 lg:grid-cols-[320px_1fr]">
      <ul aria-label="Deployments" className="grid content-start gap-1.5">
        {builds.map((b) => (
          <li key={b.id}>
            <button
              type="button"
              aria-pressed={selected === b.id}
              onClick={() => setSelected(b.id)}
              className={`grid w-full gap-1 rounded-lg px-3 py-2.5 text-left text-sm ring-1 ${selected === b.id ? 'bg-muted ring-foreground/20' : 'bg-card ring-border/60 hover:bg-muted/60'}`}
            >
              <span className="flex items-center justify-between gap-2">
                <span className="font-medium">{buildLabel(b.status)}</span>
                <span className="text-muted-foreground">{timeAgo(b.created_at)}</span>
              </span>
              <span className="flex items-center gap-2 font-mono text-[0.9em] text-muted-foreground">
                {b.commit_sha ? <span>{b.commit_sha.slice(0, 7)}</span> : <span>{b.id.slice(0, 8)}</span>}
                {b.commit_message && <span className="truncate font-sans text-foreground/80">{b.commit_message}</span>}
              </span>
              <span className="text-xs text-muted-foreground">{b.deployed_by || (b.trigger_type === 'git-push' ? 'Push' : 'Manual deploy')}</span>
              {b.error && <span className="line-clamp-2 text-xs text-red-400">{b.error}</span>}
            </button>
          </li>
        ))}
      </ul>
      <section aria-label="Build log" className="grid gap-2">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold">Build log</h2>
          {inFlight && <span className="text-xs text-muted-foreground">Live</span>}
        </div>
        <pre ref={logRef} className="h-[420px] overflow-auto whitespace-pre-wrap rounded-xl bg-background p-4 font-mono text-xs leading-relaxed text-muted-foreground ring-1 ring-border/60">{logs}</pre>
      </section>
    </div>
  );
}

function buildLabel(status: string): string {
  return ({ success: 'Deployed', failed: 'Failed', building: 'Building', queued: 'Queued', requeued: 'Requeued', interrupted: 'Interrupted' } as Record<string, string>)[status] || status;
}

function BindingsTab({ worker }: { worker: WorkerRow }) {
  // The backend stores the wrangler config in its own shape (d1_databases, kv_namespaces, queues.producers,
  // services, triggers.crons). Read that shape; a { bindings: { d1, kv, ... } } shape is accepted too.
  const wc: any = worker.wrangler_config || {};
  const b = wc.bindings || (wc.d1_databases || wc.kv_namespaces || wc.r2_buckets || wc.services || wc.queues || wc.triggers || wc.vars) ? {
    d1: wc.d1_databases || [], kv: wc.kv_namespaces || [], r2: wc.r2_buckets || [],
    queues: (wc.queues && wc.queues.producers) || [], services: wc.services || [],
    vars: wc.vars || {}, crons: (wc.triggers && wc.triggers.crons) || [],
  } : null;
  if (!b) return <p className="pt-6 text-sm text-muted-foreground">No bindings. The repository's wrangler config declares none yet.</p>;
  const sections: { title: string; rows: { key: string; detail: string }[] }[] = [
    { title: 'D1 databases', rows: (b.d1 || []).map((x: any) => ({ key: x.binding, detail: x.database_name || x.database_id || '' })) },
    { title: 'KV namespaces', rows: (b.kv || []).map((x: any) => ({ key: x.binding, detail: x.id || '' })) },
    { title: 'R2 buckets', rows: (b.r2 || []).map((x: any) => ({ key: x.binding, detail: x.bucket_name || x.bucket || '' })) },
    { title: 'Queue producers', rows: (b.queues || []).map((x: any) => ({ key: x.binding, detail: x.queue || '' })) },
    { title: 'Service bindings', rows: (b.services || []).map((x: any) => ({ key: x.binding, detail: x.service || '' })) },
    { title: 'Variables', rows: Object.keys(b.vars || {}).map((k) => ({ key: k, detail: 'Value set in config' })) },
    { title: 'Cron triggers', rows: (b.crons || []).map((c: string) => ({ key: c, detail: 'Scheduled' })) },
  ];
  const any = sections.some((s) => s.rows.length > 0);
  if (!any) return <p className="pt-6 text-sm text-muted-foreground">No bindings. The repository's wrangler config declares none yet.</p>;
  return (
    <div className="grid gap-4 pt-4">
      {sections.filter((s) => s.rows.length > 0).map((s) => (
        <Panel key={s.title} title={s.title}>
          <table className="w-full text-sm">
            <thead className="text-left text-muted-foreground">
              <tr><th scope="col" className="py-1.5 font-medium">Binding</th><th scope="col" className="py-1.5 font-medium">Resource</th></tr>
            </thead>
            <tbody>
              {s.rows.map((r) => (
                <tr key={r.key} className="border-t border-border/40">
                  <td className="py-2 font-mono text-[0.9em]">{r.key}</td>
                  <td className="py-2 font-mono text-[0.9em] text-muted-foreground">{r.detail}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      ))}
    </div>
  );
}

function SettingsTab({ worker, onSaved, onDeleted }: { worker: WorkerRow; onSaved: () => void; onDeleted: () => void }) {
  const authFetch = useAuthFetch();
  const initial = useMemo(() => {
    const e = typeof worker.env_vars === 'string' ? safeParse(worker.env_vars) : (worker.env_vars || {});
    return Object.entries(e as Record<string, string>).map(([k, v]) => ({ k, v: String(v) }));
  }, [worker.env_vars]);
  const [rows, setRows] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmName, setConfirmName] = useState('');
  const dirty = JSON.stringify(rows) !== JSON.stringify(initial);
  const keysOk = rows.every((r) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(r.k.trim()) || r.k.trim() === '');
  const dupes = new Set(rows.map((r) => r.k.trim())).size !== rows.filter((r) => r.k.trim()).length;

  const save = async () => {
    setSaving(true);
    try {
      const envVars = Object.fromEntries(rows.filter((r) => r.k.trim()).map((r) => [r.k.trim(), r.v]));
      const r = await authFetch(`/api/functions/${worker.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ envVars }) });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `Save failed (${r.status})`);
      toast.success('Environment variables saved');
      onSaved();
    } catch (e: any) { toast.error(e.message); } finally { setSaving(false); }
  };

  const remove = async () => {
    const r = await authFetch(`/api/functions/${worker.id}`, { method: 'DELETE' });
    if (!r.ok) { toast.error('Could not delete the function'); return; }
    toast.success('Function deleted');
    onDeleted();
  };

  return (
    <div className="grid gap-4 pt-4">
      <AutoDeployCard service="functions" id={worker.id} hasRepo={!!worker.git_url} />
      <Panel title="Environment variables">
        <p className="text-sm text-muted-foreground">Available to the Worker as <span className="font-mono text-[0.9em]">env.NAME</span>. Changes apply on the next deployment: rebuild after saving.</p>
        <div className="grid gap-2">
          {rows.length === 0 && <p className="text-sm text-muted-foreground">No variables.</p>}
          {rows.map((r, i) => (
            <div key={i} className="grid grid-cols-[1fr_1fr_auto] gap-2">
              <div className="grid gap-1">
                {i === 0 && <Label htmlFor={`env-k-${i}`} className="sr-only">Name</Label>}
                <Input id={`env-k-${i}`} aria-label={`Variable ${i + 1} name`} placeholder="NAME" value={r.k} onChange={(e) => setRows(rows.map((x, j) => j === i ? { ...x, k: e.target.value } : x))} className="font-mono" />
              </div>
              <Input aria-label={`Variable ${i + 1} value`} placeholder="value" value={r.v} onChange={(e) => setRows(rows.map((x, j) => j === i ? { ...x, v: e.target.value } : x))} />
              <Button variant="ghost" aria-label={`Remove variable ${i + 1}`} onClick={() => setRows(rows.filter((_, j) => j !== i))}>Remove</Button>
            </div>
          ))}
        </div>
        {!keysOk && <p role="alert" className="text-sm text-red-400">Names use letters, digits and underscores, and cannot start with a digit.</p>}
        {dupes && <p role="alert" className="text-sm text-red-400">Each name must be unique.</p>}
        <div className="flex items-center gap-2">
          <Button variant="outline" onClick={() => setRows([...rows, { k: '', v: '' }])}>Add variable</Button>
          <Button onClick={save} disabled={!dirty || !keysOk || dupes || saving}>{saving ? 'Saving…' : 'Save changes'}</Button>
        </div>
      </Panel>

      <DangerZone title="Delete function" description="Deletes the function, its deployments and its URL. Bindings and their data are kept." actionLabel="Delete function" onAction={() => setConfirmOpen(true)} />

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete {worker.name}?</DialogTitle>
            <DialogDescription>This cannot be undone. Type the worker name to confirm.</DialogDescription>
          </DialogHeader>
          <Input aria-label="Function name" value={confirmName} onChange={(e) => setConfirmName(e.target.value)} placeholder={worker.name} />
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmOpen(false)}>Cancel</Button>
            <Button variant="destructive" disabled={confirmName !== worker.name} onClick={remove}>Delete function</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function safeParse(s: string): Record<string, string> {
  try { return JSON.parse(s || '{}'); } catch { return {}; }
}
