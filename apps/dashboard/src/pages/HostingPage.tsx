/**
 * HostingPage — GenofX AI Hosting: deploy any app/repo to real VPS. List + new-deploy wizard.
 * All calls via useAuthFetch → /api/hosting/*. Loading = skeletons.
 */
import { HugeiconsIcon } from '@hugeicons/react';
import { ArrowDown01Icon as ChevronDown, Delete01Icon as Trash2, GithubIcon as Github, GlobalIcon as Globe, LinkSquare01Icon as ExternalLink, Loading03Icon as Loader2, MoreVerticalIcon as MoreVertical, PackageIcon as Package, PauseIcon as Pause, PenTool01Icon as PenTool, PlayIcon as Play, PlusSignIcon as Plus, RefreshIcon as RefreshCw, Rocket01Icon as Rocket, ServerStack01Icon as Server, Store01Icon as Store } from '@hugeicons/core-free-icons';
import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuthFetch } from '@/hooks/useAuthFetch';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { StatusBadge } from '@/components/services/StatusBadge';
import { EnvVarsEditor } from '@/components/services/EnvVarsEditor';
import { MultiRepoSelector } from '@/components/services/MultiRepoSelector';
import { Skeleton } from '@/components/ui/skeleton';
import EmptyState from '@/components/EmptyState';
import { toast } from 'sonner';
import { StatCard } from "@/components/StatCard";
import { PageHeader, ResourceList, ResourceRow } from '@/components/services/ResourceList';
import { ServiceHero } from '@/components/services/ServiceHero';
import { RegionPicker } from '@/components/hosting/RegionPicker';
import { PlanPicker } from '@/components/hosting/PlanPicker';
import { MemoryPicker } from '@/components/hosting/MemoryPicker';
import { SiteFavicon } from '@/components/services/SiteFavicon';
import { GithubIcon, GitlabIcon, DockerIcon, StoreIcon, PenToolIcon as AiPenIcon, frameworkIcon } from '@/components/brand/BrandIcons';

const FRAMEWORKS = ['auto', 'static', 'next', 'nuxt', 'astro', 'vite', 'react', 'vue', 'svelte', 'sveltekit', 'gatsby'];

export default function HostingPage() {
  const authFetch = useAuthFetch();
  const navigate = useNavigate();
  const [apps, setApps] = useState<any[]>([]);
  const [meter, setMeter] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [deleteLoading, setDeleteLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [a, m] = await Promise.all([authFetch('/api/hosting/apps'), authFetch('/api/hosting/meter')]);
      if (a.ok) setApps((await a.json()).apps || []);
      if (m.ok) setMeter(await m.json());
    } catch {} finally { setLoading(false); }
  }, [authFetch]);
  useEffect(() => { load(); }, [load]);

  // Auto-refresh the list while any app is still provisioning/building so the
  // status dots and activity update live.
  const anyTransitional = apps.some(a => ['provisioning', 'building', 'deploying', 'queued', 'migrating'].includes(a.status));
  useEffect(() => {
    if (!anyTransitional) return;
    const t = setInterval(() => { load(); }, 4000);
    return () => clearInterval(t);
  }, [anyTransitional, load]);

  const act = async (id: string, action: 'deploy' | 'sleep' | 'wake') => {
    const r = await authFetch(`/api/hosting/apps/${id}/${action}`, { method: 'POST' });
    if (r.ok) { toast.success(action === 'deploy' ? 'Redeploying' : action === 'sleep' ? 'Sleeping' : 'Waking'); load(); }
    else { const d = await r.json().catch(() => ({})); toast.error(d.error || 'Action failed'); }
  };
  const del = async () => {
    if (!deleteId) return;
    setDeleteLoading(true);
    const r = await authFetch(`/api/hosting/apps/${deleteId}`, { method: 'DELETE' });
    setDeleteLoading(false);
    setDeleteId(null);
    if (r.ok) { toast.success('App deleted'); load(); } else toast.error('Delete failed');
  };

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      <ServiceHero art="hosting" title="Hosting" />
      {/* Header */}
      <PageHeader
        title="Hosting"
        subtitle="Deploy any app, repo, or project to real infrastructure. No devops."
        actions={<Button onClick={() => navigate('/hosting/new')} className="gap-1.5"><HugeiconsIcon icon={Plus} className="h-4 w-4" /> New deployment</Button>}
      />

      {/* Stat row */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <StatCard label="Running" value={meter?.running ?? 0} />
        <StatCard label="Sleeping" value={meter?.sleeping ?? 0} />
        <StatCard label="Total apps" value={meter?.total ?? 0} />
        <StatCard label="Credits" value={`$${meter?.balance_usd ?? '0.00'}`} />
      </div>

      {/* Delete Confirmation Dialog */}
      <Dialog open={!!deleteId} onOpenChange={(v) => !v && setDeleteId(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Delete app?</DialogTitle>
            <DialogDescription>This cannot be undone. The app and its container will be permanently removed.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" size="sm" onClick={() => setDeleteId(null)} disabled={deleteLoading}>Cancel</Button>
            <Button variant="destructive" size="sm" onClick={del} disabled={deleteLoading} className="gap-1.5">
              {deleteLoading ? <HugeiconsIcon icon={Loader2} className="h-3.5 w-3.5 animate-spin"  /> : <HugeiconsIcon icon={Trash2} className="h-3.5 w-3.5"  />}
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* List */}
      {loading ? (
        <div className="space-y-2">{[1, 2, 3].map(i => <Skeleton key={i} className="h-16 w-full rounded-xl" />)}</div>
      ) : apps.length === 0 ? (
        <EmptyState
          icon={Globe}
          title="No apps yet"
          description="Deploy a Git repository, a Docker image, a snapshot, or a marketplace app."
          actionLabel="New deployment"
          onAction={() => navigate('/hosting/new')}
        />
      ) : (
        <ResourceList>
          {apps.map(app => (
            <ResourceRow
              key={app.id}
              icon={undefined}
              iconNode={<SiteFavicon src={app.icon_data} fallback="site" size="lg" fallbackNode={app.source_type === 'docker' ? <DockerIcon className="h-5 w-5 text-[#1D63ED]" /> : <GithubIcon className="h-5 w-5 text-foreground" />} />}
              onOpen={() => navigate(`/hosting/${app.id}`)}
              title={
                <span className="flex items-center gap-2">
                  {app.name}
                  <StatusBadge status={app.status} activity={app.current_activity} />
                  {app.framework && <span className="text-[10px] px-1.5 py-0.5 rounded bg-muted/40 text-muted-foreground/70">{app.framework}</span>}
                </span>
              }
              meta={app.domain ? (
                <a href={`https://${app.domain}`} target="_blank" rel="noopener" onClick={(e) => e.stopPropagation()}
                   className="text-foreground/80 hover:underline inline-flex items-center gap-1 w-fit">
                  {app.domain} <HugeiconsIcon icon={ExternalLink} className="h-3 w-3" />
                </a>
              ) : undefined}
              trailing={`${app.ram_limit_mb}MB`}
              actions={
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button className="h-8 w-8 inline-flex items-center justify-center rounded-md text-muted-foreground hover:bg-muted/60 hover:text-foreground data-[state=open]:bg-muted/60 opacity-0 group-hover:opacity-100"><HugeiconsIcon icon={MoreVertical} className="h-4 w-4" /></button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-44">
                    <DropdownMenuItem onClick={() => navigate(`/hosting/${app.id}`)}>Open</DropdownMenuItem>
                    <DropdownMenuItem onClick={() => act(app.id, 'deploy')}><HugeiconsIcon icon={RefreshCw} className="h-3.5 w-3.5 mr-2" /> Redeploy</DropdownMenuItem>
                    {app.status === 'sleeping'
                      ? <DropdownMenuItem onClick={() => act(app.id, 'wake')}><HugeiconsIcon icon={Play} className="h-3.5 w-3.5 mr-2" /> Wake</DropdownMenuItem>
                      : <DropdownMenuItem onClick={() => act(app.id, 'sleep')}><HugeiconsIcon icon={Pause} className="h-3.5 w-3.5 mr-2" /> Sleep</DropdownMenuItem>}
                    <DropdownMenuItem className="text-destructive focus:text-destructive" onClick={() => setDeleteId(app.id)}><HugeiconsIcon icon={Trash2} className="h-3.5 w-3.5 mr-2" /> Delete</DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              }
            />
          ))}
        </ResourceList>
      )}

    </div>
  );
}

// ─── New deployment wizard ───────────────────────────────────────────────────
// The wizard is organised by WHAT you deploy, not by an abstract "source".
type DeployKind = 'repo' | 'docker' | 'marketplace' | 'snapshot';

// Drop blank keys so we never send empty env entries.
const cleanEnv = (e: Record<string, string>) =>
  Object.fromEntries(Object.entries(e || {}).filter(([k]) => k.trim()));

export function NewDeploymentForm({ onCancel, onCreated }: { onCancel: () => void; onCreated: (id?: string) => void }) {
  const onOpenChange = (v: boolean) => { if (!v) onCancel(); };
  const authFetch = useAuthFetch();
  const navigate = useNavigate();
  const [kind, setKind] = useState<DeployKind>('repo');
  const [detecting, setDetecting] = useState(false);
  const [form, setForm] = useState<any>({
    repo_url: '', repo_full_name: '', branch: 'main',
    framework: 'auto', docker_image: '', port: '' as any, name: '', ram_limit_mb: 512, provider: 'github', region: '', plan: 'shared',
    // Build & run settings (all optional — empty means "auto-detect")
    build_pack: 'auto', install_command: '', build_command: '', start_command: '',
    base_directory: '', publish_directory: '', repo_port: '',
    env: {} as Record<string, string>,
  });
  const [advanced, setAdvanced] = useState(false);
  const [buildOpen, setBuildOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [snapshots, setSnapshots] = useState<any[]>([]);
  const [snapshotId, setSnapshotId] = useState<string | null>(null);
  useEffect(() => {
    if (kind !== 'snapshot') return;
    authFetch('/api/hosting/snapshots').then(r => (r.ok ? r.json() : { snapshots: [] })).then(d => setSnapshots(d.snapshots || [])).catch(() => {});
  }, [kind]);

  // When a connected repo is picked (GitHub or GitLab), set its URL + auto-detect framework.
  const onPickRepo = async (repo: any) => {
    if (!repo) return;
    const url = repo.clone_url || repo.html_url || (repo.provider === 'gitlab' ? `https://gitlab.com/${repo.full_name}` : `https://github.com/${repo.full_name}`);
    setForm((f: any) => ({ ...f, repo_url: url, repo_full_name: repo.full_name, name: repo.name || repo.full_name.split('/').pop(), branch: repo.default_branch || 'main', provider: repo.provider }));
    // Framework auto-detect is GitHub-only (uses the GitHub contents API).
    if (repo.provider === 'github') {
      setDetecting(true);
      try {
        const [owner, name] = repo.full_name.split('/');
        const r = await authFetch(`/api/github/repos/${owner}/${name}/detect-framework`);
        if (r.ok) { const d = await r.json(); if (d.framework) setForm((f: any) => ({ ...f, framework: d.framework })); }
      } catch {} finally { setDetecting(false); }
    }
  };

  const submit = async () => {
    if (kind === 'snapshot') {
      if (!snapshotId) { toast.error('Pick a snapshot'); return; }
      setCreating(true);
      try {
        const r = await authFetch(`/api/hosting/snapshots/${snapshotId}/deploy`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: form.name || undefined, ram_limit_mb: form.ram_limit_mb, region: form.region || undefined }),
        });
        const d = await r.json().catch(() => ({}));
        if (!r.ok) { toast.error(d.error || 'Could not deploy the snapshot'); return; }
        toast.success(`Restoring on ${d.region}. The app appears in your list when it starts.`);
        onOpenChange(false);
        onCreated();
      } finally { setCreating(false); }
      return;
    }
    if (kind === 'marketplace') { onOpenChange(false); navigate('/marketplace'); return; }

    setCreating(true);
    try {
      let body: any = { name: form.name || undefined, ram_limit_mb: form.ram_limit_mb, region: form.region || undefined };
      if (kind === 'docker' && form.plan.startsWith('dedicated-')) body.plan = form.plan;
      if (kind === 'docker') {
        if (!form.docker_image) { toast.error('Docker image is required'); setCreating(false); return; }
        body = { ...body, source_type: 'docker', docker_image: form.docker_image, port: form.port || undefined, env: cleanEnv(form.env) };
      } else {
        if (!form.repo_url) { toast.error('Repository is required'); setCreating(false); return; }
        // Connected repos (private included) deploy via the OAuth token → source_type github/gitlab.
        // A pasted public URL → git. Provider comes from the selected repo (default github),
        // or inferred from the URL for pasted links.
        const isConnected = !!form.repo_full_name;
        const inferredProvider = /gitlab\.com/i.test(form.repo_url) ? 'gitlab' : 'github';
        const provider = isConnected ? (form.provider || inferredProvider) : null;
        body = {
          ...body,
          source_type: isConnected ? provider : 'git',
          git_repo: form.repo_url, git_branch: form.branch,
          framework: form.framework === 'auto' ? undefined : form.framework,
          is_static: form.framework === 'static' || form.build_pack === 'static',
          build_pack: form.build_pack,
          install_command: form.install_command.trim() || undefined,
          build_command: form.build_command.trim() || undefined,
          start_command: form.start_command.trim() || undefined,
          base_directory: form.base_directory.trim() || undefined,
          publish_directory: form.publish_directory.trim() || undefined,
          port: parseInt(form.repo_port, 10) || undefined,
          env: cleanEnv(form.env),
        };
      }
      const r = await authFetch('/api/hosting/apps', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const d = await r.json().catch(() => ({}));
      if (r.ok) { toast.success('Deploying…'); onCreated(d.app?.id); }
      else toast.error(d.error || 'Deploy failed');
    } catch (e: any) { toast.error(e.message); } finally { setCreating(false); }
  };

  const KIND_BRAND: Record<string, { Icon: any; color: string }> = {
    repo: { Icon: kind === 'repo' ? GithubIcon : GithubIcon, color: 'text-foreground' },
    docker: { Icon: DockerIcon, color: 'text-foreground' },
    marketplace: { Icon: StoreIcon, color: 'text-emerald-500' },
    ai: { Icon: AiPenIcon, color: 'text-amber-500' },
  };
  const Kind = ({ v, label, icon: Icon, hint }: any) => {
    const B = KIND_BRAND[v] || { Icon: null, color: '' };
    return (
    <button onClick={() => setKind(v)} className={`flex-1 flex flex-col items-center gap-1.5 py-3 rounded-lg text-sm font-medium ring-1 ${kind === v ? 'ring-accent/60 bg-accent/10 text-foreground/80' : 'ring-border/60 bg-card text-muted-foreground hover:text-foreground hover:ring-border'}`} title={hint}>
      {B.Icon ? <B.Icon className="h-4 w-4" /> : <HugeiconsIcon icon={Icon} className="h-4 w-4" />}
      {label}
    </button>
    );
  };

  return (
    <div className="mx-auto w-full max-w-3xl p-6 space-y-6">
        <header className="text-left"><div className="flex items-center gap-3"><span className="flex h-9 w-9 items-center justify-center rounded-lg bg-muted/40 ring-1 ring-border/50"><HugeiconsIcon icon={Rocket} className="h-4 w-4 text-[hsl(var(--brand))]" /></span><h1 className="text-xl font-semibold text-foreground">New deployment</h1></div><p className="mt-1 text-sm text-muted-foreground">Deploy a repository, a Docker image, or a marketplace app to real infrastructure.</p></header>
        <div className="space-y-4">
          {/* What are you deploying? */}
          <div className="grid grid-cols-4 gap-2">
            <Kind v="repo" label="Repository" icon={Github} hint="Deploy a Git repo (public or your private GitHub repos)" />
            <Kind v="docker" label="Docker" icon={Package} hint="Deploy any public Docker image" />
            <Kind v="marketplace" label="Marketplace" icon={Store} hint="Pick a ready-made open-source app" />
            <Kind v="snapshot" label="Snapshot" icon={Package} hint="Deploy a saved copy of an app" />
          </div>

          {kind === 'snapshot' && (
            <div className="space-y-3">
              <p className="text-sm text-muted-foreground">Pick a saved copy. It is loaded onto a server in the region you choose, then started.</p>
              {snapshots.filter(s => s.status === 'ready').length === 0 && (
                <p className="text-xs text-muted-foreground">No snapshots yet. Open an app and choose Snapshots, then Save snapshot.</p>
              )}
              <div className="grid gap-2">
                {snapshots.filter(s => s.status === 'ready').map(s => (
                  <button key={s.id} type="button" onClick={() => setSnapshotId(s.id)}
                    className={`flex items-center justify-between rounded-lg px-3 py-2.5 text-left text-sm ring-1 ${snapshotId === s.id ? 'ring-accent/60 bg-accent/10' : 'ring-border/60 bg-card'}`}>
                    <span>{s.name} <span className="text-xs text-muted-foreground">· {s.slug} · {s.region || 'auto'}</span></span>
                    <span className="text-xs text-muted-foreground">{(Number(s.size_bytes) / 1048576).toFixed(1)} MB</span>
                  </button>
                ))}
              </div>
              <div className="grid gap-1.5"><label className="text-xs text-muted-foreground">Name (optional)</label><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="h-9" /></div>
              <RegionPicker value={form.region || ''} onChange={(code) => setForm({ ...form, region: code })} />
              <MemoryPicker value={form.ram_limit_mb} onChange={(m) => setForm({ ...form, ram_limit_mb: m })} />
            </div>
          )}
          {kind === 'marketplace' && (
            <p className="text-sm text-muted-foreground">Browse curated open-source apps (n8n, Gitea, databases, and more) and host them in one click. Opens the marketplace.</p>
          )}

          {kind === 'repo' && (
            <div className="space-y-3">
              <div>
                <label className="text-xs text-muted-foreground flex items-center gap-1.5"><GithubIcon className="h-3.5 w-3.5" /><GitlabIcon className="h-3.5 w-3.5" /> Your repositories (GitHub & GitLab)</label>
                <MultiRepoSelector
                  value={form.repo_full_name}
                  onSelect={(r) => onPickRepo(r)}
                  placeholder="Search & select a repository (private supported)"
                />
                <p className="text-xs text-muted-foreground/80 mt-1">Or paste any public repo URL below.</p>
              </div>
              <Input placeholder="https://github.com/user/repo or https://gitlab.com/user/repo" value={form.repo_full_name ? '' : form.repo_url} onChange={(e) => setForm({ ...form, repo_url: e.target.value, repo_full_name: '', name: e.target.value.split('/').pop()?.replace('.git', '') })} className="h-9" />
              <div className="grid grid-cols-2 gap-2">
                <div className="grid gap-1.5"><label className="text-xs text-muted-foreground">Branch</label><Input value={form.branch} onChange={(e) => setForm({ ...form, branch: e.target.value })} className="h-9" /></div>
                <div><label className="text-xs text-muted-foreground flex items-center gap-1">Framework {detecting && <HugeiconsIcon icon={Loader2} className="h-3 w-3 animate-spin"  />}</label>
                  <Select value={form.framework} onValueChange={(v) => setForm({ ...form, framework: v })}>
                    <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
                    <SelectContent>{FRAMEWORKS.map(f => <SelectItem key={f} value={f}>{f}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
              </div>
            </div>
          )}

          {kind === 'repo' && (
            <div className="rounded-xl ring-1 ring-border/60 bg-card">
              <button type="button" onClick={() => setBuildOpen(!buildOpen)} className="w-full flex items-center justify-between px-4 py-3 text-left">
                <span className="text-sm font-medium">Build &amp; run settings <span className="ml-2 text-xs font-normal text-muted-foreground">auto-detected — override if needed</span></span>
                <HugeiconsIcon icon={ChevronDown} className={`h-3.5 w-3.5 text-muted-foreground ${buildOpen ? 'rotate-180' : ''}`} />
              </button>
              {buildOpen && (
                <div className="px-4 pb-4 space-y-3.5">
                  <div>
                    <label className="text-xs text-muted-foreground">Build method</label>
                    <Select value={form.build_pack} onValueChange={(v) => setForm({ ...form, build_pack: v })}>
                      <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="auto">Auto-detect (Node, Python, Go, Ruby, PHP, Rust, Java…)</SelectItem>
                        <SelectItem value="dockerfile">Use my Dockerfile</SelectItem>
                        <SelectItem value="static">Static site (HTML / built output)</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  {form.build_pack !== 'dockerfile' && (
                    <div className="grid grid-cols-2 gap-2">
                      <div className="grid gap-1.5"><label className="text-xs text-muted-foreground">Install command</label><Input value={form.install_command} onChange={(e) => setForm({ ...form, install_command: e.target.value })} className="h-9 font-mono text-xs" placeholder="npm install" /></div>
                      <div className="grid gap-1.5"><label className="text-xs text-muted-foreground">Build command</label><Input value={form.build_command} onChange={(e) => setForm({ ...form, build_command: e.target.value })} className="h-9 font-mono text-xs" placeholder="npm run build" /></div>
                      {form.build_pack !== 'static' && (
                        <div className="grid gap-1.5"><label className="text-xs text-muted-foreground">Start command</label><Input value={form.start_command} onChange={(e) => setForm({ ...form, start_command: e.target.value })} className="h-9 font-mono text-xs" placeholder="npm start" /></div>
                      )}
                      {form.build_pack === 'static' && (
                        <div className="grid gap-1.5"><label className="text-xs text-muted-foreground">Publish directory</label><Input value={form.publish_directory} onChange={(e) => setForm({ ...form, publish_directory: e.target.value })} className="h-9 font-mono text-xs" placeholder="/dist" /></div>
                      )}
                    </div>
                  )}
                  <div className="grid grid-cols-2 gap-2">
                    <div className="grid gap-1.5"><label className="text-xs text-muted-foreground">Root directory</label><Input value={form.base_directory} onChange={(e) => setForm({ ...form, base_directory: e.target.value })} className="h-9 font-mono text-xs" placeholder="/ (repo root) — e.g. /apps/web" /></div>
                    {form.build_pack !== 'static' && (
                      <div className="grid gap-1.5"><label className="text-xs text-muted-foreground">Port</label><Input type="number" value={form.repo_port} onChange={(e) => setForm({ ...form, repo_port: e.target.value })} className="h-9" placeholder="auto (3000)" /></div>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground/80">Leave fields empty to auto-detect. Commands run on our build host; environment variables below are available at build and run time.</p>
                </div>
              )}
            </div>
          )}

          {kind === 'docker' && (
            <div className="space-y-3">
              <div className="grid gap-1.5"><label className="text-xs text-muted-foreground flex items-center gap-1.5"><DockerIcon className="h-3.5 w-3.5" /> Docker image</label>
                <Input placeholder="e.g. nginx:latest, ghcr.io/org/app:tag, redis" value={form.docker_image} onChange={(e) => setForm({ ...form, docker_image: e.target.value, name: e.target.value.split('/').pop()?.split(':')[0] })} className="h-9" />
              </div>
              <div className="grid gap-1.5"><label className="text-xs text-muted-foreground">Container port</label>
                <Input type="number" value={form.port} onChange={(e) => setForm({ ...form, port: e.target.value ? parseInt(e.target.value) : '' })} className="h-9" placeholder="Auto-detect from image" />
                <p className="text-xs text-muted-foreground/80 mt-1">Leave empty to auto-detect from the image. Set it only if your app listens on a specific port.</p>
              </div>
            </div>
          )}

          {(kind === 'repo' || kind === 'docker') && (
            <>
              <RegionPicker value={form.region || ''} onChange={(code) => setForm({ ...form, region: code })} />
              {kind === 'docker' && <PlanPicker value={form.plan} onChange={(p) => setForm({ ...form, plan: p })} />}
              {!(kind === 'docker' && form.plan.startsWith('dedicated-')) && <MemoryPicker value={form.ram_limit_mb} onChange={(m) => setForm({ ...form, ram_limit_mb: m })} />}
              <button onClick={() => setAdvanced(!advanced)} className="text-xs text-muted-foreground hover:text-foreground flex items-center gap-1"><HugeiconsIcon icon={ChevronDown} className={`h-3 w-3 transition-transform ${advanced ? 'rotate-180' : ''}`}  /> Advanced</button>
              {advanced && (
                <div className="grid grid-cols-2 gap-2">
                  <div className="grid gap-1.5"><label className="text-xs text-muted-foreground">App name</label><Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="h-9" placeholder="my-app" /></div>
                </div>
              )}
              {advanced && (
                <div>
                  <label className="text-xs text-muted-foreground">Environment variables</label>
                  <EnvVarsEditor value={form.env} onChange={(env) => setForm({ ...form, env })} />
                </div>
              )}
            </>
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-border/50 mt-1 pt-4">
            <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button onClick={submit} disabled={creating} className="gap-1.5"><HugeiconsIcon icon={Rocket} className="h-3.5 w-3.5"  /> {kind === 'marketplace' ? 'Browse marketplace' : creating ? 'Deploying…' : 'Deploy'}</Button>
          </div>
        </div>
    </div>
  );
}
