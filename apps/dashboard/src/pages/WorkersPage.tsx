/**
 * WorkersPage — Cloudflare-style Workers on GenofX (rewrite 2026-11-29).
 * Deploy wrangler.toml workers (D1/R2/KV/vars bindings, cron triggers, secrets),
 * browse versions, roll back with one click, edit + redeploy code inline.
 */
import { HugeiconsIcon } from '@hugeicons/react';
import { SourceCodeIcon as Code, Delete01Icon as Trash2, PlusSignIcon as Plus, RefreshIcon as RefreshCw, CloudIcon as Cloud, LinkSquare01Icon as Link, Time01Icon as Clock, Clock01Icon as History } from '@hugeicons/core-free-icons';
import { useState, useEffect, useCallback } from 'react';
import { useAuthFetch } from '@/hooks/useAuthFetch';
import { useDialogs } from '@/components/dialogs/DialogsProvider';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import { StatCard } from '@/components/StatCard';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import EmptyState from '@/components/EmptyState';
import { PageHeader, ResourceList, ResourceRow } from '@/components/services/ResourceList';
import { StatusBadge } from '@/components/services/StatusBadge';
import { toast } from 'sonner';
import { ServiceHero } from '@/components/services/ServiceHero';

type BindingMapEntry = { binding: string; type: string; target: string; service: string };
type Tab = 'bindings' | 'deployments' | 'queues' | 'logs' | 'code';

export default function WorkersPage() {
  useDocumentTitle('Workers');
  const authFetch = useAuthFetch();
  const { confirm } = useDialogs();
  const [workers, setWorkers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({ name: '', code: DEFAULT_CODE, toml: DEFAULT_TOML, secrets: '' });
  const [creating, setCreating] = useState(false);
  const [detail, setDetail] = useState<any>(null); // { worker, bindingMap }
  const [detailLoading, setDetailLoading] = useState(false);
  const [tab, setTab] = useState<Tab>('bindings');
  const [versions, setVersions] = useState<any[]>([]);
  const [versionsLoading, setVersionsLoading] = useState(false);
  const [editCode, setEditCode] = useState('');
  const [logs, setLogs] = useState<any>(null);
  const [queues, setQueues] = useState<any[]>([]);
  const [queueName, setQueueName] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await authFetch('/api/workers');
      if (r.ok) { const d = await r.json(); setWorkers(d.workers || []); }
    } catch {}
    setLoading(false);
  }, [authFetch]);

  useEffect(() => { load(); }, [load]);

  const loadVersions = useCallback(async (id: string) => {
    setVersionsLoading(true);
    try {
      const r = await authFetch(`/api/workers/${id}/versions`);
      if (r.ok) { const d = await r.json(); setVersions(d.versions || []); }
    } catch {}
    setVersionsLoading(false);
  }, [authFetch]);

  const loadQueues = useCallback(async () => {
    try { const r = await authFetch('/api/queues'); if (r.ok) { const d = await r.json(); setQueues(d.queues || []); } } catch {}
  }, [authFetch]);

  const createQueue = async () => {
    if (!queueName.trim()) return;
    const r = await authFetch('/api/queues', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: queueName.trim() }) });
    const d = await r.json().catch(() => ({}));
    if (r.ok) { toast.success('Queue created'); setQueueName(''); loadQueues(); } else toast.error(d.error || 'Failed');
  };

  const loadLogs = useCallback(async (id: string) => {
    try { const r = await authFetch(`/api/workers/${id}/logs`); if (r.ok) setLogs(await r.json()); } catch {}
  }, [authFetch]);

  const openDetail = async (id: string) => {
    setDetailLoading(true); setDetail(null); setTab('bindings'); setVersions([]);
    try {
      const r = await authFetch(`/api/workers/${id}`);
      if (r.ok) {
        const d = await r.json();
        setDetail(d);
        setEditCode(d.worker?.code || '');
      }
    } catch {}
    setDetailLoading(false);
  };

  const handleCreate = async () => {
    if (!form.name.trim() || !form.code.trim()) return;
    setCreating(true);
    try {
      const secrets: Record<string, string> = {};
      for (const line of form.secrets.split('\n')) {
        const eq = line.indexOf('=');
        if (eq > 0) secrets[line.slice(0, eq).trim()] = line.slice(eq + 1).trim();
      }
      const r = await authFetch('/api/workers', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: form.name.trim(), code: form.code, config: form.toml, ...(Object.keys(secrets).length ? { secrets } : {}) }),
      });
      const d = await r.json().catch(() => ({}));
      if (r.ok) {
        toast.success(d.worker?.status === 'error' ? `Deployed with errors: ${d.error?.slice(0, 80)}` : 'Worker deployed');
        setShowCreate(false); setForm({ name: '', code: DEFAULT_CODE, toml: DEFAULT_TOML, secrets: '' }); load();
      } else toast.error(d.error || 'Failed to deploy worker');
    } catch (e: any) { toast.error(e.message); }
    setCreating(false);
  };

  const handleRedeploy = async () => {
    if (!detail?.worker) return;
    setSaving(true);
    try {
      const r = await authFetch(`/api/workers/${detail.worker.id}`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: editCode }),
      });
      const d = await r.json().catch(() => ({}));
      if (r.ok) { toast.success('Redeployed — new version saved'); openDetail(detail.worker.id); load(); }
      else toast.error(d.error || 'Redeploy failed');
    } catch (e: any) { toast.error(e.message); }
    setSaving(false);
  };

  const handleRollback = async (version: number) => {
    if (!detail?.worker) return;
    if (!(await confirm({ title: `Roll back to v${version}?`, description: 'The worker serves this version again immediately.', confirmText: 'Roll back', variant: 'default' }))) return;
    const r = await authFetch(`/api/workers/${detail.worker.id}/versions/${version}/activate`, { method: 'POST' });
    const d = await r.json().catch(() => ({}));
    if (r.ok) { toast.success(`Rolled back to v${version}`); openDetail(detail.worker.id); load(); }
    else toast.error(d.error || 'Rollback failed');
  };

  const handleDelete = async (id: string, name: string) => {
    if (!(await confirm({ title: `Delete worker "${name}"?`, description: 'This cannot be undone.', confirmText: 'Delete', variant: 'danger' }))) return;
    const r = await authFetch(`/api/workers/${id}`, { method: 'DELETE' });
    if (r.ok) { toast.success('Deleted'); if (detail?.worker?.id === id) setDetail(null); load(); }
  };

  const totalInvocations = workers.reduce((s: number, w: any) => s + Number(w.invocations || 0), 0);
  const cronWorkers = workers.filter((w: any) => (w.crons || []).length > 0).length;

  return (
    <div className="p-6 max-w-5xl mx-auto space-y-6 pb-20">
      <ServiceHero art="workers" title="Workers" />
      <PageHeader
        title="Workers"
        subtitle="Cloudflare-style Workers (wrangler.toml) on GenofX — D1, R2, KV bindings, cron triggers, versions + rollback"
        actions={
          <>
            <Button variant="outline" size="sm" className="gap-1.5" onClick={load}><HugeiconsIcon icon={RefreshCw} className="h-3.5 w-3.5"  /> Refresh</Button>
            <Button size="sm" onClick={() => setShowCreate(true)} className="gap-1.5"><HugeiconsIcon icon={Plus} className="h-3.5 w-3.5"  /> New worker</Button>
          </>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard icon={Cloud} label="Workers" value={workers.length} color="text-foreground/80" />
        <StatCard icon={Code} label="Running" value={workers.filter(w => w.status === 'active').length} color="text-green-500" />
        <StatCard icon={Link} label="Invocations" value={totalInvocations} color="text-blue-500" />
        <StatCard icon={Clock} label="Cron workers" value={cronWorkers} color="text-amber-500" />
      </div>

      {loading ? (
        <div className="space-y-3">{[1, 2, 3].map(i => <div key={i} className="h-16 rounded-xl bg-muted/30 animate-pulse" />)}</div>
      ) : workers.length === 0 ? (
        <EmptyState
          icon={Cloud}
          title="No Workers yet"
          description="Deploy a Cloudflare-style Worker with a wrangler.toml — bindings map to GenofX services, crons actually fire, every deploy is versioned."
          actionLabel="New Worker"
          onAction={() => setShowCreate(true)}
        />
      ) : (
        <ResourceList>
          {workers.map((w: any) => (
            <ResourceRow
              key={w.id}
              icon={Cloud}
              title={w.name}
              meta={w.public_url || w.url}
              trailing={<StatusBadge status={w.status} />}
              onOpen={() => openDetail(w.id)}
              actions={
                <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => handleDelete(w.id, w.name)}>
                  <HugeiconsIcon icon={Trash2} className="h-4 w-4 text-destructive"  />
                </Button>
              }
            />
          ))}
        </ResourceList>
      )}

      {/* Detail panel — tabs: bindings / deployments / code */}
      {(detail || detailLoading) && (
        <div className="rounded-2xl border border-border/40 bg-card p-5 space-y-4">
          {detailLoading || !detail ? (
            <div className="h-24 rounded-xl bg-muted/30 animate-pulse" />
          ) : (
            <>
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-semibold">{detail.worker.name}</h3>
                  <StatusBadge status={detail.worker.status} />
                  {(detail.worker.crons || []).map((c: string) => (
                    <span key={c} className="inline-flex items-center gap-1 text-[10px] font-mono px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-500">{c}</span>
                  ))}
                </div>
                <a href={detail.worker.public_hostname ? `https://${detail.worker.public_hostname}.genofx.tech` : detail.worker.url} target="_blank" rel="noopener" className="text-[11px] text-foreground/80 hover:underline flex items-center gap-1">
                  <HugeiconsIcon icon={Link} className="h-3 w-3"  /> {detail.worker.public_hostname ? `${detail.worker.public_hostname}.genofx.tech` : detail.worker.url.replace('https://', '')}
                </a>
              </div>

              <div className="flex gap-1 border-b border-border/40">
                {([['bindings', 'Bindings'], ['deployments', 'Deployments'], ['queues', 'Queues'], ['logs', 'Logs'], ['code', 'Code']] as [Tab, string][]).map(([t, label]) => (
                  <button key={t} onClick={() => { setTab(t); if (t === 'deployments') loadVersions(detail.worker.id); if (t === 'logs') loadLogs(detail.worker.id); if (t === 'queues') loadQueues(); }}
                    className={`px-3 py-1.5 text-xs font-medium border-b-2 -mb-px transition-colors ${tab === t ? 'border-accent text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'}`}>
                    {label}
                  </button>
                ))}
              </div>

              {tab === 'bindings' && (
                <div className="overflow-x-auto rounded-xl border border-border/40">
                  <table className="w-full text-xs">
                    <thead className="bg-muted/50">
                      <tr>
                        <th className="text-left px-3 py-2 font-semibold">Binding</th>
                        <th className="text-left px-3 py-2 font-semibold">Type</th>
                        <th className="text-left px-3 py-2 font-semibold">Target</th>
                        <th className="text-left px-3 py-2 font-semibold">GenofX service</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(detail.bindingMap || []).map((b: BindingMapEntry, i: number) => (
                        <tr key={i} className="border-t border-border/30">
                          <td className="px-3 py-2 font-mono font-semibold">{b.binding}</td>
                          <td className="px-3 py-2">{b.type}</td>
                          <td className="px-3 py-2 font-mono text-muted-foreground">{b.target}</td>
                          <td className="px-3 py-2">{b.service}</td>
                        </tr>
                      ))}
                      {!(detail.bindingMap || []).length && (
                        <tr className="border-t border-border/30"><td colSpan={4} className="px-3 py-3 text-muted-foreground text-center">No bindings — add d1_databases / r2_buckets / kv_namespaces to your wrangler.toml.</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              )}

              {tab === 'deployments' && (
                <div className="rounded-xl border border-border/40 divide-y divide-border/30">
                  {versionsLoading ? (
                    <div className="p-4 text-xs text-muted-foreground">Loading versions…</div>
                  ) : versions.length === 0 ? (
                    <div className="p-4 text-xs text-muted-foreground">No versions yet — every deploy (and rollback) creates one, last 10 kept.</div>
                  ) : versions.map((v: any, i: number) => (
                    <div key={v.id} className="flex items-center justify-between px-4 py-2.5">
                      <div className="flex items-center gap-3 text-xs">
                        <span className="font-mono font-semibold">v{v.version}</span>
                        <span className="text-muted-foreground">{new Date(v.created_at).toLocaleString()}</span>
                        <span className="text-muted-foreground font-mono">{v.bytes}b</span>
                        {v.message && <span className="text-muted-foreground/80 truncate max-w-48">{v.message}</span>}
                        {i === 0 && <span className="text-[10px] px-1.5 py-0.5 rounded bg-green-500/10 text-green-500">latest</span>}
                      </div>
                      <Button variant="outline" size="sm" className="h-6 text-[11px]" onClick={() => handleRollback(v.version)} disabled={saving}>
                        <HugeiconsIcon icon={History} className="h-3 w-3 mr-1"  /> Roll back
                      </Button>
                    </div>
                  ))}
                </div>
              )}

              {tab === 'queues' && (
                <div className="space-y-3">
                  <div className="flex gap-2">
                    <Input placeholder="queue-name (letters, digits, dashes)" value={queueName} onChange={e => setQueueName(e.target.value)} className="h-8 text-xs flex-1" />
                    <Button size="sm" className="h-8" onClick={createQueue} disabled={!queueName.trim()}>Create</Button>
                  </div>
                  <div className="rounded-xl border border-border/40 divide-y divide-border/30">
                    {queues.length === 0 && <div className="p-4 text-xs text-muted-foreground">No queues. Create one here, then bind it in wrangler.toml with [[queues.producers]] (send) and [[queues.consumers]] (your worker's queue(batch, env) handler fires on delivery).</div>}
                    {queues.map(q => (
                      <div key={q.id} className="flex items-center justify-between px-4 py-2.5 text-xs">
                        <div className="flex items-center gap-3">
                          <span className="font-mono font-semibold">{q.name}</span>
                          <span className="text-muted-foreground">pending: <b className="text-foreground">{q.depth}</b></span>
                          {q.dead > 0 && <span className="text-destructive">dead: {q.dead}</span>}
                          {q.consumer_worker_id === detail.worker.id && <span className="text-[10px] px-1.5 py-0.5 rounded bg-green-500/10 text-green-500">THIS WORKER CONSUMES</span>}
                          {q.consumer_worker_id && q.consumer_worker_id !== detail.worker.id && <span className="text-[10px] text-muted-foreground">consumed by another worker</span>}
                          {!q.consumer_worker_id && <span className="text-[10px] text-amber-500">no consumer</span>}
                        </div>
                        <div className="flex gap-2">
                          {q.dead > 0 && <button className="text-[10px] text-muted-foreground hover:text-foreground underline" onClick={async () => { await authFetch(`/api/queues/${q.name}/purge`, { method: 'POST' }); loadQueues(); }}>purge dead</button>}
                          <button className="text-[10px] text-destructive hover:underline" onClick={async () => { if (await confirm({ title: `Delete queue "${q.name}"?`, description: 'Pending messages are deleted too.', confirmText: 'Delete', variant: 'danger' })) { await authFetch(`/api/queues/${q.name}`, { method: 'DELETE' }); loadQueues(); } }}>delete</button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {tab === 'logs' && (
                <div className="space-y-2">
                  {logs?.summary && (
                    <div className="flex gap-4 text-[11px] text-muted-foreground pb-1">
                      <span>24h invocations: <b className="text-foreground">{logs.summary.total_24h}</b></span>
                      <span>24h errors: <b className={logs.summary.errors_24h > 0 ? 'text-destructive' : 'text-foreground'}>{logs.summary.errors_24h}</b></span>
                      <span>avg: <b className="text-foreground">{logs.summary.avg_duration_ms}ms</b></span>
                    </div>
                  )}
                  <div className="rounded-xl border border-border/40 divide-y divide-border/30 max-h-64 overflow-y-auto">
                    {(logs?.invocations || []).map((inv: any, i: number) => (
                      <div key={i} className="flex items-center justify-between px-4 py-2 text-xs font-mono">
                        <span className={inv.status === 'success' ? 'text-green-500' : 'text-red-400'}>{inv.status} {inv.response_status || ''}</span>
                        <span className="text-muted-foreground">{inv.duration_ms}ms</span>
                        <span className="text-muted-foreground">{new Date(inv.created_at).toLocaleString()}</span>
                      </div>
                    ))}
                    {!(logs?.invocations || []).length && <div className="p-4 text-xs text-muted-foreground">No invocations yet — every request to the worker's URL logs here.</div>}
                  </div>
                </div>
              )}

              {tab === 'code' && (
                <div className="space-y-2">
                  <textarea
                    value={editCode}
                    onChange={e => setEditCode(e.target.value)}
                    spellCheck={false}
                    className="w-full h-72 font-mono text-xs bg-muted/40 rounded-lg p-3 border border-border/50 outline-none focus:border-accent/40 resize-y"
                  />
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] text-muted-foreground">Saving creates a new version — roll back any time from Deployments.</span>
                    <Button size="sm" onClick={handleRedeploy} disabled={saving || editCode === (detail.worker.code || '')}>
                      {saving ? 'Deploying…' : 'Save & deploy'}
                    </Button>
                  </div>
                </div>
              )}

              {detail.worker.last_error && <div className="text-xs text-destructive bg-destructive/10 border border-destructive/30 rounded-lg p-2 font-mono">{detail.worker.last_error}</div>}
            </>
          )}
        </div>
      )}

      {/* Create dialog */}
      <Dialog open={showCreate} onOpenChange={setShowCreate}>
        <DialogContent className="sm:max-w-3xl max-h-[85vh] overflow-y-auto">
          <DialogHeader><DialogTitle>New Worker</DialogTitle></DialogHeader>
          <div className="space-y-3 py-2">
            <Input placeholder="my-worker" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} />
            <div>
              <label className="text-[11px] font-semibold text-muted-foreground uppercase ">Worker code (export default &#123; fetch, scheduled &#125;)</label>
              <textarea
                value={form.code}
                onChange={e => setForm({ ...form, code: e.target.value })}
                spellCheck={false}
                className="w-full h-48 mt-1 font-mono text-xs bg-muted/40 rounded-lg p-3 border border-border/50 outline-none focus:border-accent/40 resize-y"
              />
            </div>
            <div>
              <label className="text-[11px] font-semibold text-muted-foreground uppercase ">wrangler.toml</label>
              <textarea
                value={form.toml}
                onChange={e => setForm({ ...form, toml: e.target.value })}
                spellCheck={false}
                className="w-full h-40 mt-1 font-mono text-xs bg-muted/40 rounded-lg p-3 border border-border/50 outline-none focus:border-accent/40 resize-y"
              />
            </div>
            <div>
              <label className="text-[11px] font-semibold text-muted-foreground uppercase ">Secrets (optional — one KEY=value per line, encrypted, injected as env)</label>
              <textarea
                value={form.secrets}
                onChange={e => setForm({ ...form, secrets: e.target.value })}
                spellCheck={false}
                placeholder={'API_KEY=sk-...\nOTHER_SECRET=...'}
                className="w-full h-16 mt-1 font-mono text-xs bg-muted/40 rounded-lg p-3 border border-border/50 outline-none focus:border-accent/40 resize-y"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setShowCreate(false)}>Cancel</Button>
            <Button onClick={handleCreate} disabled={creating || !form.name.trim() || !form.code.trim()}>
              {creating ? 'Deploying…' : 'Deploy'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

const DEFAULT_CODE = `export default {
  async fetch(request, env) {
    // D1 (SQLite over the GenofX document store)
    await env.DB.prepare('CREATE TABLE IF NOT EXISTS hits (id INTEGER PRIMARY KEY, at TEXT)').run();
    await env.DB.prepare('INSERT INTO hits (at) VALUES (?)').bind(new Date().toISOString()).run();
    const total = (await env.DB.prepare('SELECT COUNT(*) AS c FROM hits').all())[0].c;
    return Response.json({ ok: true, hits: total });
  },
  // optional — fires on each cron in [triggers] below
  async scheduled(event, env, ctx) {
    await env.DB.prepare('INSERT INTO hits (at) VALUES (?)').bind('cron:' + event.scheduledTime).run();
  },
};`;

const DEFAULT_TOML = `name = "my-worker"
main = "index.js"
compatibility_date = "2026-01-01"

[vars]
EXAMPLE = "hello"

[triggers]
crons = ["*/15 * * * *"]

[[d1_databases]]
binding = "DB"
database_name = "my-db"`;
