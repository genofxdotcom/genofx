/**
 * HostingDetail — a hosted app's control panel. Tabs: Overview / Deployments /
 * Logs / Env / Domains / Settings. All via useAuthFetch → /api/hosting/apps/:id/*.
 */
import { HugeiconsIcon } from '@hugeicons/react';
import { ArrowLeft01Icon as ArrowLeft, Delete01Icon as Trash2, LinkSquare01Icon as ExternalLink, Loading03Icon as Loader2, PauseIcon as Pause, PlayIcon as Play, RefreshIcon as RefreshCw } from '@hugeicons/core-free-icons';
import { CustomDomainPanel } from '@/components/services/CustomDomainPanel';
import { useState, useEffect, useCallback, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useAuthFetch } from '@/hooks/useAuthFetch';
import { Button } from '@/components/ui/button';
import { AutoDeployCard } from '@/components/services/AutoDeployCard';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { StatusBadge } from '@/components/services/StatusBadge';
import { DetailTabsList, type DetailTabDef } from '@/components/services/DetailTabs';
import { Activity01Icon as HActivity, Rocket01Icon as HRocket, CommandLineIcon as HTerminal, Folder01Icon as HFolder, GlobalIcon as HGlobe, Settings01Icon as HSettings } from '@hugeicons/core-free-icons';
import { DeployStageBar } from '@/components/services/DeployStageBar';
import { EnvVarsEditor } from '@/components/services/EnvVarsEditor';
import { Skeleton } from '@/components/ui/skeleton';
import { InfoTile, DangerZone } from '@/components/services/ResourceList';
import { RegionValue } from '@/components/hosting/RegionPicker';
import { RAM_OPTIONS_MB, perHourUsd, perMonthUsd, moneyHour, money, ramLabel } from '@/lib/hostingPricing';
import { GithubIcon, DockerIcon, frameworkIcon } from '@/components/brand/BrandIcons';
import { SiteFavicon } from '@/components/services/SiteFavicon';
import { toast } from 'sonner';

// Sections of the app page (same tab component as Functions and Pages).
const HOST_TABS: DetailTabDef[] = [
  { value: 'overview', label: 'Overview', icon: HActivity },
  { value: 'deployments', label: 'Deployments', icon: HRocket },
  { value: 'logs', label: 'Logs', icon: HTerminal },
  { value: 'env', label: 'Env', icon: HFolder },
  { value: 'domains', label: 'Domains', icon: HGlobe },
  { value: 'snapshots', label: 'Snapshots', icon: HFolder },
  { value: 'settings', label: 'Settings', icon: HSettings },
];

export default function HostingDetail() {
  const { id } = useParams<{ id: string }>();
  const authFetch = useAuthFetch();
  const navigate = useNavigate();
  const [app, setApp] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState('overview');
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const scrollPos = useRef<Record<string, number>>({});

  const handleTabChange = (next: string) => {
    if (scrollRef.current) {
      scrollPos.current[tab] = scrollRef.current.scrollTop;
    }
    setTab(next);
    requestAnimationFrame(() => {
      if (scrollRef.current) {
        scrollRef.current.scrollTop = scrollPos.current[next] || 0;
      }
    });
  };

  const [connIssue, setConnIssue] = useState(false);
  const load = useCallback(async () => {
    try {
      const r = await authFetch(`/api/hosting/apps/${id}`);
      if (r.ok) { setApp((await r.json()).app); setConnIssue(false); }
      // ONLY a genuine 404 means the app is gone. A slow build host, a 5xx, a network blip or a
      // backend restart must NOT look like deletion (this used to bounce you to the list while
      // your app was still deploying) — keep the last known state and keep retrying.
      else if (r.status === 404) { toast.error('App not found'); navigate('/hosting'); return; }
      else setConnIssue(true);
    } catch { setConnIssue(true); }
    setLoading(false);
  }, [id, authFetch, navigate]);
  useEffect(() => { load(); }, [load]);

  // If the very first load failed transiently there is no app to show yet — keep retrying.
  useEffect(() => {
    if (!connIssue || app) return;
    const t = setInterval(() => { load(); }, 4000);
    return () => clearInterval(t);
  }, [connIssue, app, load]);

  // Auto-refresh while the app is in a transitional state so the status dot and
  // current activity update live (red/yellow-spinning/green) without a manual refresh.
  const transitional = app && ['provisioning', 'building', 'deploying', 'queued', 'migrating'].includes(app.status);
  useEffect(() => {
    if (!transitional) return;
    const t = setInterval(() => { load(); }, 3000);
    return () => clearInterval(t);
  }, [transitional, load]);

  const act = async (action: 'deploy' | 'sleep' | 'wake') => {
    const r = await authFetch(`/api/hosting/apps/${id}/${action}`, { method: 'POST' });
    if (r.ok) { toast.success('Done'); load(); } else toast.error('Action failed');
  };
  const del = async () => {
    setDeleteLoading(true);
    const r = await authFetch(`/api/hosting/apps/${id}`, { method: 'DELETE' });
    setDeleteLoading(false);
    setDeleteOpen(false);
    if (r.ok) { toast.success('Deleted'); navigate('/hosting'); } else toast.error('Delete failed');
  };

  if (loading) return <div className="p-6 max-w-4xl mx-auto space-y-4"><Skeleton className="h-10 w-64" /><Skeleton className="h-40 w-full rounded-xl" /></div>;
  if (!app) {
    return (
      <div className="p-6 max-w-4xl mx-auto">
        <div className="rounded-xl ring-1 ring-border/60 bg-card px-5 py-6 text-center">
          <HugeiconsIcon icon={Loader2} className="h-5 w-5 animate-spin mx-auto text-muted-foreground" />
          <p className="mt-3 text-sm font-medium">Can't reach the server right now</p>
          <p className="mt-1 text-sm text-muted-foreground">Your app is not affected. Retrying automatically…</p>
        </div>
      </div>
    );
  }

  return (
    <div className="p-6 max-w-4xl mx-auto space-y-5">
      {/* Delete Confirmation Dialog */}
      <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Delete app?</DialogTitle>
            <DialogDescription>This cannot be undone. The app and its container will be permanently removed.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" size="sm" onClick={() => setDeleteOpen(false)} disabled={deleteLoading}>Cancel</Button>
            <Button variant="destructive" size="sm" onClick={del} disabled={deleteLoading} className="gap-1.5">
              {deleteLoading ? <HugeiconsIcon icon={Loader2} className="h-3.5 w-3.5 animate-spin"  /> : <HugeiconsIcon icon={Trash2} className="h-3.5 w-3.5"  />}
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Header */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <Button variant="ghost" size="sm" onClick={() => navigate('/hosting')} className="h-8 w-8 p-0"><HugeiconsIcon icon={ArrowLeft} className="h-4 w-4"  /></Button>
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold text-foreground truncate flex items-center gap-3"><span className="h-12 w-12 rounded-2xl bg-muted/40 ring-1 ring-border/50 flex items-center justify-center shrink-0"><SiteFavicon src={app.icon_data} fallback="site" size="xl" fallbackNode={app.source_type === 'docker' ? <DockerIcon className="h-6 w-6 text-[#1D63ED]" /> : <GithubIcon className="h-6 w-6 text-foreground" />} /></span>{app.name} <StatusBadge status={app.status} activity={app.current_activity} /></h1>
            {app.domain && <a href={`https://${app.domain}`} target="_blank" rel="noopener" className="text-xs text-foreground/80 hover:underline flex items-center gap-1">{app.domain} <HugeiconsIcon icon={ExternalLink} className="h-3 w-3"  /></a>}
            {transitional && app.current_activity && (
              <p className="text-xs text-yellow-600 mt-0.5 flex items-center gap-1">
                <HugeiconsIcon icon={Loader2} className="h-3 w-3 animate-spin" /> {app.current_activity}…
              </p>
            )}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => act('deploy')} className="gap-1.5"><HugeiconsIcon icon={RefreshCw} className="h-3.5 w-3.5"  /> Redeploy</Button>
          {app.status === 'sleeping'
            ? <Button variant="outline" size="sm" onClick={() => act('wake')} className="gap-1.5"><HugeiconsIcon icon={Play} className="h-3.5 w-3.5"  /> Wake</Button>
            : <Button variant="outline" size="sm" onClick={() => act('sleep')} className="gap-1.5"><HugeiconsIcon icon={Pause} className="h-3.5 w-3.5"  /> Sleep</Button>}
          <Button variant="destructive" size="sm" onClick={() => setDeleteOpen(true)} className="gap-1.5"><HugeiconsIcon icon={Trash2} className="h-3.5 w-3.5"  /> Delete</Button>
        </div>
      </div>

      {connIssue && (
        <p className="text-xs text-amber-500 flex items-center gap-1.5">
          <HugeiconsIcon icon={Loader2} className="h-3 w-3 animate-spin" /> Reconnecting… showing the last known status.
        </p>
      )}
      {app.health?.diagnosis && !app.health.ok && ['unhealthy', 'crashed'].includes(app.status) && (
        <HealthCard appId={id!} health={app.health} status={app.status} onGo={(t) => handleTabChange(t)} onRedeploy={() => act('deploy')} onChanged={load} />
      )}
      {app.health?.last_autofix && app.health.ok && (
        <p className="text-xs text-muted-foreground rounded-lg ring-1 ring-border/50 bg-card px-4 py-2.5">
          Auto-fixed: we {app.health.last_autofix.type === 'set_port' ? `changed the port from ${app.health.last_autofix.from} to ${app.health.last_autofix.to}` : 'forced the app to listen on 0.0.0.0'} after it returned a Bad Gateway.
        </p>
      )}
      {transitional && (
        <div className="rounded-xl ring-1 ring-border/60 bg-card px-4 py-4">
          <DeployStageBar stages={app.current_stages} />
        </div>
      )}

      <Tabs value={tab} onValueChange={handleTabChange}>
        <DetailTabsList ariaLabel="App sections" tabs={HOST_TABS} />

        <div ref={scrollRef} className="overflow-auto" style={{ maxHeight: 'calc(100vh - 220px)' }}>
        <TabsContent value="overview" className="mt-4">
          <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
            <InfoTile label="Status" value={transitional && app.current_activity ? app.current_activity : app.status} />
            <InfoTile label="Region" value={<RegionValue code={(app as any).region} />} />
            <InfoTile label="Framework" value={<span className="inline-flex items-center gap-1.5">{(() => { const F = frameworkIcon(app.framework); return <F.Icon className={`h-3.5 w-3.5 ${F.color}`} />; })()}{app.framework || (app.is_static ? 'static' : 'auto')}</span>} />
            <InfoTile label="Memory" value={ramLabel(app.ram_limit_mb)} />
            <InfoTile label="Price" value={`${moneyHour(perHourUsd(app.ram_limit_mb))}/hour · ${money(perMonthUsd(app.ram_limit_mb))}/month`} />
            <InfoTile label="Source" value={app.source_type} />
            <InfoTile label="Repo" value={app.git_repo ? app.git_repo.replace('https://github.com/', '') : '—'} mono />
          </div>
        </TabsContent>

        <TabsContent value="deployments" className="mt-4"><DeploymentsTab id={id!} /></TabsContent>
        <TabsContent value="logs" className="mt-4"><LogsTab id={id!} /></TabsContent>
        <TabsContent value="env" className="mt-4"><EnvTab id={id!} initial={app.env_vars || {}} /></TabsContent>
        <TabsContent value="domains" className="mt-4"><DomainsTab id={id!} defaultDomain={app.domain} /></TabsContent>
        <TabsContent value="snapshots" className="mt-4"><SnapshotsTab id={id!} /></TabsContent>
        <TabsContent value="settings" className="mt-4 space-y-5">
          <SettingsTab app={app} onSaved={load} />
          <DangerZone
            description="Deleting removes the app and its container. This cannot be undone."
            actionLabel="Delete app"
            icon={Trash2}
            onAction={() => setDeleteOpen(true)}
          />
        </TabsContent>
        </div>
      </Tabs>
    </div>
  );
}

function DeploymentsTab({ id }: { id: string }) {
  const authFetch = useAuthFetch();
  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [openId, setOpenId] = useState<string | null>(null);

  const fetchRows = useCallback(() => {
    return authFetch(`/api/hosting/apps/${id}/deployments`)
      .then(r => r.ok ? r.json() : { deployments: [] })
      .then(d => setRows(d.deployments || []))
      .finally(() => setLoading(false));
  }, [id, authFetch]);

  useEffect(() => { fetchRows(); }, [fetchRows]);

  // Auto-open the in-flight deployment (else the newest) once, so logs are visible immediately.
  const autoOpened = useRef(false);
  useEffect(() => {
    if (autoOpened.current || rows.length === 0) return;
    const active = rows.find(d => ['queued', 'building', 'deploying'].includes(d.status));
    setOpenId((active || rows[0]).id);
    autoOpened.current = true;
  }, [rows]);

  // Auto-refresh the list while any deployment is still in flight.
  const anyActive = rows.some(d => ['queued', 'building', 'deploying'].includes(d.status));
  useEffect(() => {
    if (!anyActive) return;
    const t = setInterval(() => { fetchRows(); }, 3000);
    return () => clearInterval(t);
  }, [anyActive, fetchRows]);

  if (loading) return <Skeleton className="h-24 w-full rounded-xl" />;
  if (rows.length === 0) return <p className="text-sm text-muted-foreground">No deployments yet.</p>;

  return (
    <div className="rounded-xl overflow-hidden ring-1 ring-border/60 divide-y divide-border/50">
      {rows.map(d => {
        const active = ['queued', 'building', 'deploying'].includes(d.status);
        const isOpen = openId === d.id;
        return (
          <div key={d.id}>
            <button
              onClick={() => setOpenId(isOpen ? null : d.id)}
              className="w-full flex items-center justify-between px-4 py-3 text-sm hover:bg-muted/10 text-left min-h-[56px]"
            >
              <div className="flex items-center gap-2 min-w-0">
                <StatusBadge status={d.status} activity={d.phase} />
                {d.commit_sha && <span className="font-mono text-xs">{d.commit_sha.slice(0, 7)}</span>}
                {d.commit_message && <span className="text-xs text-muted-foreground truncate max-w-[280px]">{d.commit_message}</span>}
                <span className="text-xs text-muted-foreground shrink-0">{d.deployed_by || (d.trigger === 'manual' ? 'Manual deploy' : d.trigger)}</span>
                {active && d.phase && <span className="text-xs text-yellow-600 truncate">{d.phase}…</span>}
                {d.status === 'success' && d.build_seconds != null && <span className="text-xs text-muted-foreground">{d.build_seconds}s</span>}
              </div>
              <span className="text-xs text-muted-foreground shrink-0">{new Date(d.created_at).toLocaleString()}</span>
            </button>
            {(d.stages || active) && <div className="px-4 pb-3 -mt-0.5"><DeployStageBar stages={d.stages} size="sm" /></div>}
            {isOpen && <DeploymentLogs appId={id} depId={d.id} autoRefresh={active} />}
          </div>
        );
      })}
    </div>
  );
}

function DeploymentLogs({ appId, depId, autoRefresh }: { appId: string; depId: string; autoRefresh: boolean }) {
  const authFetch = useAuthFetch();
  const [data, setData] = useState<{ logs: string; phase?: string; status?: string; error?: string } | null>(null);
  const [loading, setLoading] = useState(true);

  const fetchLogs = useCallback(() => {
    return authFetch(`/api/hosting/apps/${appId}/deployments/${depId}/logs`)
      .then(r => r.ok ? r.json() : { logs: '' })
      .then(d => setData(d))
      .finally(() => setLoading(false));
  }, [appId, depId, authFetch]);

  useEffect(() => { fetchLogs(); }, [fetchLogs]);
  useEffect(() => {
    if (!autoRefresh) return;
    const t = setInterval(() => { fetchLogs(); }, 3000);
    return () => clearInterval(t);
  }, [autoRefresh, fetchLogs]);

  return (
    <div className="px-4 pb-3">
      {data?.error && <p className="text-xs text-red-500 mb-2 font-mono break-words">{data.error}</p>}
      {loading && !data ? <Skeleton className="h-40 w-full rounded-lg" /> : (
        <pre className="bg-zinc-950 text-zinc-300 text-xs font-mono rounded-lg ring-1 ring-border/40 p-4 max-h-80 overflow-auto whitespace-pre-wrap">{data?.logs?.trim() || 'No build logs captured for this deployment.'}</pre>
      )}
    </div>
  );
}

function LogsTab({ id }: { id: string }) {
  const authFetch = useAuthFetch();
  const [logs, setLogs] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const fetchLogs = useCallback(() => {
    setLoading(true);
    authFetch(`/api/hosting/apps/${id}/logs?lines=300`).then(r => r.ok ? r.json() : { logs: [] }).then(d => {
      setLogs(Array.isArray(d.logs) ? d.logs.join('\n') : (typeof d.logs === 'string' ? d.logs : JSON.stringify(d.logs || '', null, 2)));
    }).finally(() => setLoading(false));
  }, [id, authFetch]);
  useEffect(() => { fetchLogs(); }, [fetchLogs]);
  return (
    <div className="space-y-2">
      <div className="flex justify-end"><Button variant="outline" size="sm" onClick={fetchLogs} className="gap-1.5 h-7 text-xs"><HugeiconsIcon icon={RefreshCw} className="h-3 w-3"  /> Refresh</Button></div>
      {loading ? <Skeleton className="h-80 w-full rounded-lg" /> : (
        <pre className="bg-zinc-950 text-zinc-300 text-xs font-mono rounded-lg ring-1 ring-border/40 p-4 h-80 overflow-auto whitespace-pre-wrap">{logs || 'No logs yet.'}</pre>
      )}
    </div>
  );
}

function EnvTab({ id, initial }: { id: string; initial: Record<string, string> }) {
  const authFetch = useAuthFetch();
  const [env, setEnv] = useState<Record<string, string>>(initial);
  const [saving, setSaving] = useState(false);
  const save = async () => {
    setSaving(true);
    const clean = Object.fromEntries(Object.entries(env).filter(([k]) => k.trim()));
    const r = await authFetch(`/api/hosting/apps/${id}/env`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ env: clean }) });
    if (r.ok) toast.success('Env saved (redeploy to apply)'); else toast.error('Save failed');
    setSaving(false);
  };
  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">Environment variables are stored securely and injected into the container. Redeploy to apply.</p>
      <EnvVarsEditor value={env} onChange={setEnv} />
      <Button size="sm" onClick={save} disabled={saving} className="gap-1.5">{saving ? <HugeiconsIcon icon={Loader2} className="h-3.5 w-3.5 animate-spin"  /> : null} Save env</Button>
    </div>
  );
}

/** Snapshots: a saved copy of this app's files (stored in R2, billed at the storage rate). */
function SnapshotsTab({ id }: { id: string }) {
  const authFetch = useAuthFetch();
  const [items, setItems] = useState<any[]>([]);
  const [busy, setBusy] = useState(false);
  const json = { 'Content-Type': 'application/json' };
  const load = useCallback(async () => {
    const r = await authFetch(`/api/hosting/apps/${id}/snapshots`);
    if (r.ok) { const d = await r.json(); setItems(d.snapshots || []); }
  }, [id, authFetch]);
  useEffect(() => {
    load();
    const t = setInterval(load, 8000);
    return () => clearInterval(t);
  }, [load]);

  const create = async () => {
    setBusy(true);
    try {
      const r = await authFetch(`/api/hosting/apps/${id}/snapshots`, { method: 'POST', headers: json, body: JSON.stringify({}) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) toast.error(d.error || 'Could not save a snapshot');
      else { toast.success('Saving snapshot. It appears here when ready.'); load(); }
    } finally { setBusy(false); }
  };
  const remove = async (sn: any) => {
    const r = await authFetch(`/api/hosting/snapshots/${sn.id}`, { method: 'DELETE' });
    if (r.ok) { toast.success('Snapshot deleted'); load(); }
    else { const d = await r.json().catch(() => ({})); toast.error(d.error || 'Delete failed'); }
  };
  const deploy = async (sn: any) => {
    const r = await authFetch(`/api/hosting/snapshots/${sn.id}/deploy`, { method: 'POST', headers: json, body: JSON.stringify({ region: sn.region || undefined }) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) toast.error(d.error || 'Could not deploy the snapshot');
    else toast.success(`Restoring as a new app on ${d.region}. It appears in your list when it starts.`);
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-medium">Snapshots</h3>
          <p className="text-xs text-muted-foreground">A saved copy of this app's files. Billed at the storage rate.</p>
        </div>
        <Button size="sm" onClick={create} disabled={busy}>Save snapshot</Button>
      </div>
      {items.length === 0 ? (
        <p className="text-sm text-muted-foreground">No snapshots yet.</p>
      ) : (
        <div className="divide-y divide-border/50 rounded-xl ring-1 ring-border/60 bg-card">
          {items.map((sn) => (
            <div key={sn.id} className="flex items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0">
                <div className="text-sm truncate">{sn.name}</div>
                <div className="text-xs text-muted-foreground">
                  {new Date(sn.created_at).toLocaleString()} · {(Number(sn.size_bytes) / 1048576).toFixed(1)} MB · {sn.status}{sn.error ? ` · ${sn.error}` : ''}
                </div>
              </div>
              <div className="flex shrink-0 gap-2">
                {sn.status === 'ready' && <Button size="sm" variant="outline" onClick={() => deploy(sn)}>Deploy as new app</Button>}
                <Button size="sm" variant="ghost" onClick={() => remove(sn)} disabled={sn.status === 'creating'}>Delete</Button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function DomainsTab({ id, defaultDomain }: { id: string; defaultDomain: string }) {
  return (
    <div className="space-y-4">
      <InfoTile
        label="Default domain"
        value={<a href={`https://${defaultDomain}`} target="_blank" rel="noopener" className="text-foreground/80 hover:underline">{defaultDomain}</a>}
      />
      <CustomDomainPanel service="hosting" refId={id} />
    </div>
  );
}


// ── Diagnosis card: what is wrong, why, and what to do ──────────────────────────────────────
function HealthCard({ appId, health, status, onGo, onRedeploy, onChanged }: { appId: string; health: any; status: string; onGo: (tab: string) => void; onRedeploy: () => void; onChanged: () => void }) {
  const authFetch = useAuthFetch();
  const [adding, setAdding] = useState(false);
  const dx = health.diagnosis;
  const t = dx.fix?.type;
  const addDatabase = async () => {
    setAdding(true);
    const r = await authFetch(`/api/hosting/apps/${appId}/add-database`, { method: 'POST' });
    const d = await r.json().catch(() => ({}));
    setAdding(false);
    if (r.ok) { toast.success('Database added — redeploying your app'); onChanged(); } else toast.error(d.error || 'Could not add a database');
  };
  const tab = ['add_database', 'add_env'].includes(t) ? 'env' : ['set_port', 'check_start_command', 'increase_ram'].includes(t) ? 'settings' : t === 'view_logs' ? 'logs' : null;
  const tabLabel: Record<string, string> = { env: 'Open environment', settings: 'Open settings', logs: 'View logs' };
  return (
    <div className="rounded-xl ring-1 ring-red-500/30 bg-red-500/[0.05] px-5 py-4">
      <div className="flex items-start gap-3">
        <span className="mt-1.5 h-2 w-2 rounded-full bg-red-500 shrink-0" />
        <div className="min-w-0 flex-1 grid gap-1.5">
          <p className="text-sm font-semibold text-foreground">{dx.title}</p>
          <p className="text-sm text-muted-foreground">{dx.detail}</p>
          {dx.evidence && <p className="text-xs font-mono text-red-400/90 bg-foreground/5 rounded-md px-2.5 py-1.5 break-words">{dx.evidence}</p>}
          <div className="flex flex-wrap items-center gap-2 pt-1.5">
            {t === 'add_database'
              ? <Button size="sm" onClick={addDatabase} disabled={adding} className="gap-1.5">{adding && <HugeiconsIcon icon={Loader2} className="h-3.5 w-3.5 animate-spin" />} Add a database</Button>
              : tab && <Button size="sm" onClick={() => onGo(tab)}>{dx.fix?.label || tabLabel[tab]}</Button>}
            <Button size="sm" variant="outline" onClick={onRedeploy}>Redeploy</Button>
            <span className="text-xs text-muted-foreground">{status === 'crashed' ? 'Crash loop detected' : `HTTP ${health.http_status || 'no response'}`} · checked {health.checked_at ? new Date(health.checked_at).toLocaleTimeString() : 'just now'}</span>
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Settings: port / commands / memory, applied with a redeploy ────────────────────────────
function SettingsTab({ app, onSaved }: { app: any; onSaved: () => void }) {
  const authFetch = useAuthFetch();
  const [f, setF] = useState({ port: app.port ? String(app.port) : '', start_command: app.start_command || '', build_command: app.build_command || '', install_command: app.install_command || '', ram_limit_mb: String(app.ram_limit_mb || 256) });
  const [saving, setSaving] = useState(false);
  const isImage = app.source_type === 'docker';
  const save = async () => {
    setSaving(true);
    const body: any = { ram_limit_mb: parseInt(f.ram_limit_mb, 10) };
    if (f.port) body.port = parseInt(f.port, 10);
    if (!isImage) { body.start_command = f.start_command; body.build_command = f.build_command; body.install_command = f.install_command; }
    const r = await authFetch(`/api/hosting/apps/${app.id}/settings`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const d = await r.json().catch(() => ({}));
    setSaving(false);
    if (r.ok) { toast.success('Saved — redeploying with the new settings'); onSaved(); } else toast.error(d.error || 'Could not save settings');
  };
  return (
    <div className="grid gap-4">
      <AutoDeployCard service="hosting" id={app.id} hasRepo={!!app.git_repo} />
    <div className="rounded-xl ring-1 ring-border/60 bg-card px-5 py-4 space-y-4">
      <div className="grid gap-1.5"><p className="text-sm font-semibold">Runtime settings</p><p className="text-xs text-muted-foreground">Changing these redeploys the app. Use the port your app actually listens on — a mismatch shows as Bad Gateway.</p></div>
      <div className="grid grid-cols-2 gap-3">
        <div className="grid gap-1.5"><label className="text-xs text-muted-foreground">Port</label><Input type="number" value={f.port} onChange={(e) => setF({ ...f, port: e.target.value })} className="h-9 mt-1" placeholder="e.g. 3000" /></div>
        <div className="grid gap-1.5"><label className="text-xs text-muted-foreground">Memory</label>
          <Select value={f.ram_limit_mb} onValueChange={(v) => setF({ ...f, ram_limit_mb: v })}>
            <SelectTrigger className="h-9 mt-1"><SelectValue /></SelectTrigger>
            <SelectContent>{RAM_OPTIONS_MB.map(m => <SelectItem key={m} value={String(m)}>{ramLabel(m)} · {moneyHour(perHourUsd(m))}/hour · {money(perMonthUsd(m))}/month</SelectItem>)}</SelectContent>
          </Select>
        </div>
        {!isImage && (<>
          <div className="grid gap-1.5"><label className="text-xs text-muted-foreground">Install command</label><Input value={f.install_command} onChange={(e) => setF({ ...f, install_command: e.target.value })} className="h-9 mt-1 font-mono text-xs" placeholder="npm install" /></div>
          <div className="grid gap-1.5"><label className="text-xs text-muted-foreground">Build command</label><Input value={f.build_command} onChange={(e) => setF({ ...f, build_command: e.target.value })} className="h-9 mt-1 font-mono text-xs" placeholder="npm run build" /></div>
          <div className="col-span-2"><label className="text-xs text-muted-foreground">Start command</label><Input value={f.start_command} onChange={(e) => setF({ ...f, start_command: e.target.value })} className="h-9 mt-1 font-mono text-xs" placeholder="npm start" /></div>
        </>)}
      </div>
      <Button size="sm" onClick={save} disabled={saving} className="gap-1.5">{saving && <HugeiconsIcon icon={Loader2} className="h-3.5 w-3.5 animate-spin" />} Save &amp; redeploy</Button>
    </div>
    </div>
  );
}
