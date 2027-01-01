/**
 * PagesPage — Static web hosting dashboard
 *
 * Rich UI with:
 * - Header stats (total sites, deployments, storage, last deploy)
 * - Site cards with domain badge, status, and preview link
 * - 3-step create wizard (Source → Config → Deploy)
 * - Detail view with deployment history, config panel, and stats
 */
import { HugeiconsIcon } from '@hugeicons/react';
import { Activity01Icon as Activity, AlertCircleIcon as AlertCircle, ArrowLeft01Icon as ArrowLeft, ArrowRight01Icon as ArrowRight, CheckmarkCircle02Icon as CheckCircle2, Clock01Icon as Clock, CodeIcon as Code2, ElectricHomeIcon as Zap, Folder01Icon as Folder, GitBranchIcon as GitBranch, GlobalIcon as Globe, HardDriveIcon as HardDrive, LinkSquare01Icon as ExternalLink, PlusSignIcon as Plus, Rocket01Icon as Rocket, Search01Icon as Search, Settings01Icon as Settings, Upload01Icon as Upload, MoreVerticalIcon as MoreVertical, Delete01Icon as Trash2 } from '@hugeicons/core-free-icons';
import { useState, useEffect } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useAuthFetch } from '@/hooks/useAuthFetch';
import { formatBytes } from '@/lib/utils';
import { useDialogs } from '@/components/dialogs/DialogsProvider';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { MultiRepoSelector } from '@/components/services/MultiRepoSelector';
import { CustomDomainPanel } from '@/components/services/CustomDomainPanel';
import { StatusBadge } from '@/components/services/StatusBadge';
import { DetailTabsList, type DetailTabDef } from '@/components/services/DetailTabs';
import { SourceChips } from '@/components/services/SourceChips';
import { Tabs } from '@/components/ui/tabs';
import { ItemLimitBar } from '@/components/services/ItemLimitBar';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { toast } from 'sonner';
import { StatCard } from "@/components/StatCard";
import EmptyState from '@/components/EmptyState';
import { BuildLogDialog } from '@/components/builds/BuildLogDialog';
import { PageHeader, ResourceList, ResourceRow, InfoTile, DangerZone } from '@/components/services/ResourceList';
import { frameworkIcon } from '@/components/brand/BrandIcons';
import { FrameworkIcon, FRAMEWORK_OPTIONS } from '@/components/services/FrameworkIcon';
import { FrameworkPicker } from '@/components/services/FrameworkPicker';
import { SiteFavicon } from '@/components/services/SiteFavicon';
import { DeployStageBar, type DeployStage } from '@/components/services/DeployStageBar';
import { WizardSteps } from '@/components/services/WizardSteps';
import { ServiceHero } from '@/components/services/ServiceHero';
import { AutoDeployCard } from '@/components/services/AutoDeployCard';

// Sections of the site page (same tab component as Functions and Hosting).
const PAGES_TABS: DetailTabDef[] = [
  { value: 'overview', label: 'Overview', icon: Activity, accent: '#8B5CF6' },
  { value: 'deployments', label: 'Deployments', icon: Rocket, accent: '#3B82F6' },
  { value: 'analytics', label: 'Analytics', icon: Clock, accent: '#EC4899' },
  { value: 'edge-functions', label: 'Edge Functions', icon: Code2, accent: '#06B6D4' },
  { value: 'settings', label: 'Settings', icon: Settings, accent: '#F59E0B' },
];

export default function PagesPage() {
  const authFetch = useAuthFetch();
  const { confirm } = useDialogs();
  const [sites, setSites] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [limitRefresh, setLimitRefresh] = useState(0);
  const [view, setView] = useState<'list' | 'create' | 'detail'>('list');
  const [selected, setSelected] = useState<any>(null);
  const [searchTerm, setSearchTerm] = useState('');

  // Create wizard
  const [wizardStep, setWizardStep] = useState(0);
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [gitUrl, setGitUrl] = useState('');
  const [branch, setBranch] = useState('main');
  const [buildCommand, setBuildCommand] = useState('npm run build');
  const [outputDir, setOutputDir] = useState('dist');
  // monorepo: the folder of the site inside the repository ('' = the repository root)
  const [rootDir, setRootDir] = useState('');
  const [functionFiles, setFunctionFiles] = useState<string[]>([]);
  const [creating, setCreating] = useState(false);
  const [uploadedFiles, setUploadedFiles] = useState<File[]>([]);
  // 'auto' (the default) detects the framework from the repository; detectedFw is what was found
  const [framework, setFramework] = useState('auto');
  const [detectedFw, setDetectedFw] = useState<string | null>(null);
  const detectedLabel = detectedFw ? (FRAMEWORK_OPTIONS.find(o => o.value === detectedFw)?.label || detectedFw) : null;
  const [slugMsg, setSlugMsg] = useState<string | null>(null);
  const [createdId, setCreatedId] = useState<string | null>(null);
  const [deployRow, setDeployRow] = useState<any>(null);
  // ── Create flow: the deploy step follows the real build phase (site deployments, polled) ──
  useEffect(() => { if (view !== 'create') setCreatedId(null); }, [view]);
  useEffect(() => {
    if (!createdId) return;
    let stop = false;
    const tick = async () => {
      const r = await authFetch(`/api/pages/sites/${createdId}/deployments`).catch(() => null);
      if (r && r.ok && !stop) { const d = await r.json(); setDeployRow((d.deployments || [])[0] || null); }
    };
    tick();
    const t = setInterval(tick, 2500);
    return () => { stop = true; clearInterval(t); };
  }, [createdId]);
  const createdAt = deployRow?.created_at || new Date().toISOString();



  // GitHub
  const [repos, setRepos] = useState<any[]>([]);
  const [ghConnected, setGhConnected] = useState(false);
  const [repoFullName, setRepoFullName] = useState('');

  // Detail view tabs
  // Detail tab lives in the URL (?tab=), so a deployment or settings link opens the right tab.
  const [searchParams, setSearchParams] = useSearchParams();
  const { id: routeId } = useParams();
  const navigate = useNavigate();
  // the URL selects the site: /pages/:id opens that site's detail, as /functions/:id does
  useEffect(() => {
    if (!routeId || !sites.length) return;
    const s = sites.find((x: any) => x.id === routeId);
    if (s && selected?.id !== s.id) { setSelected(s); setView('detail'); }
  }, [routeId, sites]);
  const tabParam = searchParams.get('tab');
  const detailTab = (['overview', 'deployments', 'analytics', 'edge-functions', 'settings'] as const).includes(tabParam as any) ? (tabParam as 'overview' | 'deployments' | 'analytics' | 'edge-functions' | 'settings') : 'overview';
  const setDetailTab = (t: 'overview' | 'deployments' | 'analytics' | 'edge-functions' | 'settings') => setSearchParams(t === 'overview' ? {} : { tab: t }, { replace: true });
  const [deployments, setDeployments] = useState<any[]>([]);
  const [buildSourceBusy, setBuildSourceBusy] = useState(false);
  const [deploymentsLoading, setDeploymentsLoading] = useState(false);
  const [analyticsData, setAnalyticsData] = useState<any>(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);
  const [edgeFunctions, setEdgeFunctions] = useState<any[]>([]);
  const [edgeFnLoading, setEdgeFnLoading] = useState(false);

  const loadSites = async () => {
    const r = await authFetch('/api/pages/sites');
    if (r.ok) { const d = await r.json(); setSites(d.sites || []); }
    setLoading(false);
    // Bump so any mounted ItemLimitBar re-fetches the live count after create/delete.
    setLimitRefresh(k => k + 1);
  };

  useEffect(() => { loadSites(); }, [authFetch]);

  const loadRepos = async () => {
    const status = await authFetch('/api/github/status');
    if (status.ok) {
      const d = await status.json();
      setGhConnected(d.connected);
      if (d.connected) {
        const r = await authFetch('/api/github/repos?per_page=50');
        if (r.ok) { const rd = await r.json(); setRepos(rd.repos || []); }
      }
    }
  };

  useEffect(() => { loadRepos(); }, [authFetch]);

  // Activate any deployment (rollback = activate an older one) — atomic pointer swap
  const handleActivate = async (siteId: string, depId: string) => {
    if (!(await confirm({ title: 'Activate this deployment?', description: 'Your site immediately serves this deployment. Older deployments stay available for later rollbacks.', confirmText: 'Activate', variant: 'default' }))) return;
    try {
      const r = await authFetch(`/api/pages/sites/${siteId}/deployments/${depId}/activate`, { method: 'POST' });
      const d = await r.json().catch(() => ({}));
      if (r.ok) { toast.success('Deployment active'); loadDeployments(siteId); }
      else toast.error(d.error || 'Activation failed');
    } catch (e: any) { toast.error(e.message); }
  };

  const loadDeployments = async (siteId: string) => {
    setDeploymentsLoading(true);
    try {
      const r = await authFetch(`/api/pages/sites/${siteId}/deployments`);
      if (r.ok) { const d = await r.json(); setDeployments(d.deployments || []); }
    } catch {} finally { setDeploymentsLoading(false); }
  };

  const loadAnalytics = async (siteId: string) => {
    setAnalyticsLoading(true);
    try {
      const r = await authFetch(`/api/pages/sites/${siteId}/analytics`);
      if (r.ok) { const d = await r.json(); setAnalyticsData(d); }
    } catch {} finally { setAnalyticsLoading(false); }
  };

  const loadEdgeFunctions = async (siteId: string) => {
    setEdgeFnLoading(true);
    try {
      const r = await authFetch(`/api/pages/sites/${siteId}/edge-functions`);
      if (r.ok) { const d = await r.json(); setEdgeFunctions(d.functions || []); }
    } catch {} finally { setEdgeFnLoading(false); }
  };

  const createSite = async () => {
    setSlugMsg(null);
    if (!name.trim() || !slug.trim() || !gitUrl) { toast.error('Choose a repository, then a name and subdomain'); return; }
    setCreating(true);
    try {
      // the subdomain is checked here, when the user clicks Deploy (not as they type)
      const c = await authFetch(`/api/pages/sites/check-slug?slug=${encodeURIComponent(slug)}`);
      const cd = await c.json().catch(() => ({ available: false, reason: 'Could not check the subdomain. Try again.' }));
      if (!cd.available) { setSlugMsg(cd.reason); return; }
      const r = await authFetch('/api/pages/sites', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, slug, gitUrl, branch, buildCommand, outputDir, framework, rootDir: rootDir.trim() || null }),
      });
      const d = await r.json();
      if (!r.ok) {
        if (r.status === 409) setSlugMsg(d.error || 'That subdomain is taken. Pick another.');
        else toast.error(d.error || 'Create failed');
        return;
      }
      setDeployRow(null);
      setCreatedId(d.site.id);
      loadSites();
      // A git site builds at once: creating it is the first deploy; the deploy step follows its phases
      deploySite(d.site.id);
    } catch (e: any) { toast.error(e.message); }
    finally { setCreating(false); }
  };

  const autoDetectFramework = async (dir: string = rootDir) => {
    if (!gitUrl) return;
    // Try to detect framework from repo's package.json via GitHub API
    try {
      const repoPath = gitUrl.replace('https://github.com/', '');
      const [owner, repo] = repoPath.split('/');
      const r = await authFetch(`/api/github/repos/${owner}/${repo}/detect-framework?rootDir=${encodeURIComponent(dir.trim())}`);
      if (r.ok) {
        const d = await r.json();
        setFunctionFiles(Array.isArray(d.functions) ? d.functions : []);
        if (d.buildCommand) setBuildCommand(d.buildCommand);
        if (d.outputDir) setOutputDir(d.outputDir);
        if (d.branch) setBranch(d.branch);
        if (d.framework) setDetectedFw(d.framework);
      }
    } catch {
      // Fallback: use defaults based on selected repo's language
      const selectedRepo = repos.find((r: any) => r.html_url === gitUrl);
      if (selectedRepo?.language) {
        const presets: Record<string, { build: string; output: string }> = {
          'TypeScript': { build: 'npm run build', output: 'dist' },
          'JavaScript': { build: 'npm run build', output: 'dist' },
          'Vue': { build: 'npm run build', output: 'dist' },
          'Svelte': { build: 'npm run build', output: 'build' },
        };
        const preset = presets[selectedRepo.language];
        if (preset) { setBuildCommand(preset.build); setOutputDir(preset.output); }
      }
    }
  };

  const [logBuild, setLogBuild] = useState<string | null>(null);
  const deploySite = async (siteId: string) => {
    const r = await authFetch(`/api/pages/sites/${siteId}/deploy`, { method: 'POST' });
    const d = await r.json();
    if (r.ok) {
      loadSites();
      if (d.deployment?.build_id) { setLogBuild(d.deployment.build_id); loadDeployments(siteId); }   // git site: watch OUR build live
      else toast.success('Deployment ready for upload');
    }
    else { toast.error(d.error || 'Deploy failed'); }
  };

  const deleteSite = async (id: string) => {
    if (!(await confirm({ title: 'Delete site?', description: 'This removes all files and edge functions. This cannot be undone.', confirmText: 'Delete', variant: 'danger' }))) return;
    const r = await authFetch(`/api/pages/sites/${id}`, { method: 'DELETE' });
    if (r.ok) { toast.success('Deleted'); setView('list'); loadSites(); }
  };

  // Stats
  // storage_bytes comes back as a string (bigint): coerce before summing, or the total concatenates
  const totalStorage = sites.reduce((s, site) => s + Number(site.storage_bytes || 0), 0);
  const liveCount = sites.filter(s => s.status === 'live').length;

  const filtered = sites.filter(s =>
    !searchTerm || s.name?.toLowerCase().includes(searchTerm.toLowerCase()) || s.slug?.toLowerCase().includes(searchTerm.toLowerCase())
  );

  // ═══════════════════════════════════════════════════════════════════
  // LIST VIEW
  // ═══════════════════════════════════════════════════════════════════

  if (view === 'list') return (
    <div className="p-6 max-w-6xl mx-auto space-y-5">
      <ServiceHero art="pages" title="Pages" />
      <PageHeader
        title="Pages"
        subtitle="Deploy static websites. Push a repo or upload files — instantly live."
        actions={
          <Button size="sm" onClick={() => { setView('create'); setWizardStep(0); loadRepos(); }} className="gap-1.5">
            <HugeiconsIcon icon={Plus} className="h-4 w-4"  /> New site
          </Button>
        }
      />

      {/* Stats */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <StatCard label="Total Sites" value={sites.length} icon={Globe} accent="text-foreground/80" />
        <StatCard label="Live" value={liveCount} icon={Activity} accent="text-green-500" />
        <StatCard label="Storage" value={formatBytes(totalStorage)} icon={HardDrive} accent="text-blue-500" />
        <StatCard label="Last Deploy" value={sites[0]?.last_deployed_at ? new Date(sites[0].last_deployed_at).toLocaleDateString() : '—'} icon={Clock} />
      </div>

      {/* Search */}
      {sites.length > 0 && (
        <div className="relative">
          <HugeiconsIcon icon={Search} className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground"  />
          <Input value={searchTerm} onChange={e => setSearchTerm(e.target.value)} placeholder="Search sites..." className="pl-9 h-9" />
        </div>
      )}

      {/* Sites Grid */}
      {loading ? (
        <div className="flex items-center justify-center py-20">
          <div className="h-5 w-5 rounded-full border-2 border-primary border-t-transparent animate-spin" />
        </div>
      ) : filtered.length === 0 && !searchTerm ? (
        <EmptyState
          icon={Globe}
          title="No sites yet"
          description="Connect a Git repository or upload static files to go live."
          actionLabel="Create Site"
          onAction={() => { setView('create'); setWizardStep(0); loadRepos(); }}
        />
      ) : (
        <ResourceList>
          {filtered.map(s => (
            <ResourceRow
              key={s.id}
              iconNode={<SiteFavicon src={s.icon_data} fallback="site" />}
              onOpen={() => { setSelected(s); setView('detail'); navigate('/pages/' + s.id); }}
              title={
                <span className="flex items-center gap-2">
                  {s.name}
                  <StatusBadge status={s.status} />
                </span>
              }
              meta={
                <span className="flex items-center gap-3">
                  <span className="font-mono">{s.slug}.genofx.page</span>
                  <span className="flex items-center gap-1"><HugeiconsIcon icon={Folder} className="h-3 w-3" /> {s.file_count || 0}</span>
                  <span className="flex items-center gap-1"><HugeiconsIcon icon={HardDrive} className="h-3 w-3" /> {formatBytes(s.storage_bytes || 0)}</span>
                  {s.git_url && (
                    <span className="hidden md:flex items-center gap-1 font-mono truncate max-w-[200px]">
                      <HugeiconsIcon icon={GitBranch} className="h-3 w-3" /> {s.git_url.replace('https://github.com/', '')}
                    </span>
                  )}
                </span>
              }
              trailing={
                s.deploy_url ? (
                  <a href={s.deploy_url} target="_blank" rel="noopener noreferrer" onClick={e => e.stopPropagation()} className="text-muted-foreground hover:text-foreground/80 flex items-center gap-1">
                    <HugeiconsIcon icon={ExternalLink} className="h-3 w-3" /> Visit
                  </a>
                ) : undefined
              }
              actions={
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button className="h-8 w-8 inline-flex items-center justify-center rounded-md text-muted-foreground hover:bg-muted/60 hover:text-foreground data-[state=open]:bg-muted/60 opacity-0 group-hover:opacity-100" onClick={e => e.stopPropagation()}>
                      <HugeiconsIcon icon={MoreVertical} className="h-4 w-4" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-44">
                    <DropdownMenuItem onClick={() => { setSelected(s); setView('detail'); navigate('/pages/' + s.id); }}><HugeiconsIcon icon={ExternalLink} className="h-3 w-3 mr-2" /> Open</DropdownMenuItem>
                    <DropdownMenuItem onClick={() => deploySite(s.id)}><HugeiconsIcon icon={Rocket} className="h-3 w-3 mr-2" /> Deploy</DropdownMenuItem>
                    <DropdownMenuItem onClick={() => deleteSite(s.id)} className="text-destructive"><HugeiconsIcon icon={Trash2} className="h-3 w-3 mr-2" /> Delete</DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              }
            />
          ))}
        </ResourceList>
      )}
      <BuildLogDialog buildId={logBuild} title="Site build" onClose={() => setLogBuild(null)} onDone={(b) => { loadSites(); b.status === 'success' ? toast.success('Site is live') : toast.error('Build failed: see the log'); }} />
    </div>
  );

  // ═══════════════════════════════════════════════════════════════════
  // CREATE VIEW (3-step wizard)
  // ═══════════════════════════════════════════════════════════════════

  if (view === 'create') return (
    <div className="p-6 max-w-3xl mx-auto space-y-4">
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="sm" onClick={() => { setView('list'); navigate('/pages'); }} className="h-8 w-8 p-0">
          <HugeiconsIcon icon={ArrowLeft} className="h-4 w-4"  />
        </Button>
        <div>
          <h1 className="text-xl font-semibold text-foreground">Create site</h1>
          <p className="text-xs text-muted-foreground">Deploy a static website in 3 steps</p>
        </div>
      </div>

      <WizardSteps steps={['Repository', 'Details', 'Deploy']} current={wizardStep} />

      <ItemLimitBar itemType="pages" label="Pages" refreshKey={limitRefresh} onLimitChange={loadSites} />

      {/* Create flow: repository, details, deploy */}
      {wizardStep === 0 && (
        <div className="space-y-4">
          <div>
            <label className="text-xs font-medium text-muted-foreground mb-1 block">Repository</label>
            <MultiRepoSelector
              value={repoFullName}
              onSelect={(r) => {
                setGitUrl(r.clone_url || r.html_url || '');
                setRepoFullName(r.full_name);
                if (!name) {
                  const n = r.name || r.full_name.split('/').pop() || '';
                  setName(n);
                  setSlug(n.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''));
                }
              }}
              placeholder="Search and choose a repository"
            />
            <p className="mt-2 text-xs text-muted-foreground">Choose from your connected GitHub or GitLab accounts. Each push can redeploy the site.</p>
          </div>
          <div className="flex justify-end pt-2">
            <Button onClick={() => { setWizardStep(1); autoDetectFramework(); }} disabled={!gitUrl || sites.length >= 10} className="gap-1.5">
              Next <HugeiconsIcon icon={ArrowRight} className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      )}

      {wizardStep === 1 && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium text-muted-foreground mb-1 block">Name</label>
              <Input value={name} onChange={e => setName(e.target.value)} placeholder="My site" className="h-9" />
            </div>
            <div>
              <label className="text-xs font-medium text-muted-foreground mb-1 block">Subdomain</label>
              <div className="flex items-center">
                <Input value={slug} onChange={e => { setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '')); setSlugMsg(null); }} placeholder="my-site" className="h-9 rounded-r-none" />
                <span className="h-9 px-2 flex items-center text-xs text-muted-foreground bg-muted border border-border/60 border-l-0 rounded-r-md whitespace-nowrap">.genofx.page</span>
              </div>
              <p className="mt-1 text-[11px] text-muted-foreground">Checked when you deploy.</p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="col-span-2">
              <label className="text-xs font-medium text-muted-foreground mb-2 block">Framework</label>
              <FrameworkPicker
                value={framework}
                detectedLabel={detectedLabel}
                options={FRAMEWORK_OPTIONS.map(o => ({ value: o.value, label: o.label }))}
                renderIcon={(v) => <FrameworkIcon framework={v} fallback="static" className="h-6 w-6" />}
                onChange={(v) => {
                  setFramework(v);
                  // a fixed choice sets its build and output folder; auto keeps what detection found
                  const p = FRAMEWORK_OPTIONS.find(o => o.value === (v === 'auto' ? detectedFw : v));
                  if (p) { setBuildCommand(p.build); setOutputDir(p.output); }
                }}
              />
              <p className="mt-2 text-[11px] text-muted-foreground">{framework === 'auto' ? (detectedLabel ? 'Using what was found in the repository. Pick a framework to override it.' : 'Pick a repository and GenofX reads its framework.') : 'Using the framework you picked.'}</p>
            </div>
            <div>
              <label className="text-xs font-medium text-muted-foreground mb-1 block">Branch</label>
              <Input value={branch} onChange={e => setBranch(e.target.value)} className="h-9 font-mono text-xs" />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium text-muted-foreground mb-1 block">Build command</label>
              <Input value={buildCommand} onChange={e => setBuildCommand(e.target.value)} className="h-9 font-mono text-xs" placeholder="none for a plain static site" />
            </div>
            <div>
              <label className="text-xs font-medium text-muted-foreground mb-1 block">Output folder</label>
              <Input value={outputDir} onChange={e => setOutputDir(e.target.value)} className="h-9 font-mono text-xs" />
            </div>
          </div>
          <div>
            <label className="text-xs font-medium text-muted-foreground mb-1 block">Root directory</label>
            <Input value={rootDir} onChange={e => setRootDir(e.target.value)} onBlur={() => autoDetectFramework(rootDir)} className="h-9 font-mono text-xs" placeholder="empty for the repository root, or a monorepo folder such as apps/site" />
            <p className="mt-1 text-[11px] text-muted-foreground">Only this folder is built and served. The rest of the repository is ignored.</p>
          </div>
          {functionFiles.length > 0 && (
            <p className="text-xs text-muted-foreground">functions/ found ({functionFiles.length} file{functionFiles.length === 1 ? '' : 's'}). They will run as this site's /api/* routes.</p>
          )}

          <div className="flex justify-between pt-2">
            <Button variant="ghost" onClick={() => setWizardStep(0)}>Back</Button>
            <Button onClick={() => setWizardStep(2)} disabled={!name.trim() || !slug.trim()} className="gap-1.5">
              Next <HugeiconsIcon icon={ArrowRight} className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      )}

      {wizardStep === 2 && (
        <div className="space-y-4">
          {!createdId ? (
            <div className="p-5 rounded-xl ring-1 ring-border/60 bg-card space-y-3">
              <div className="flex items-center gap-3">
                <span className="h-10 w-10 rounded-lg bg-muted/40 ring-1 ring-border/50 flex items-center justify-center">
                  <FrameworkIcon framework={framework === 'auto' ? detectedFw : framework} fallback="static" className="h-5 w-5" />
                </span>
                <div className="min-w-0">
                  <p className="text-sm font-semibold truncate">{name}</p>
                  <p className="text-xs text-muted-foreground font-mono truncate">{slug}.genofx.page</p>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div><span className="text-muted-foreground">Repository</span> <span className="font-mono">{repoFullName}</span></div>
                <div><span className="text-muted-foreground">Branch</span> <span className="font-mono">{branch}</span></div>
                <div><span className="text-muted-foreground">Build</span> <span className="font-mono">{buildCommand || 'no build step'}</span></div>
                <div><span className="text-muted-foreground">Output</span> <span className="font-mono">{outputDir}/</span></div>
              </div>
              {slugMsg && <p className="text-xs text-rose-400">{slugMsg}</p>}
            </div>
          ) : (
            <div className="p-5 rounded-xl ring-1 ring-border/60 bg-card space-y-3">
              <DeployStageBar stages={stagesFrom(deployRow, createdAt)} />
              <p className="text-xs text-muted-foreground">{deployMessage(deployRow)}</p>
            </div>
          )}

          <div className="flex justify-between pt-2">
            <Button variant="ghost" onClick={() => setWizardStep(1)} disabled={!!createdId || creating}>Back</Button>
            {!createdId ? (
              <Button onClick={createSite} disabled={creating} className="gap-1.5">
                <HugeiconsIcon icon={Rocket} className="h-3.5 w-3.5" /> {creating ? 'Checking subdomain…' : 'Deploy'}
              </Button>
            ) : deployRow?.status === 'success' ? (
              <Button onClick={() => { setView('list'); setWizardStep(0); navigate('/pages/' + createdId); }} className="gap-1.5">
                Open site <HugeiconsIcon icon={ArrowRight} className="h-3.5 w-3.5" />
              </Button>
            ) : deployRow?.status === 'failed' ? (
              <Button variant="outline" onClick={() => { setView('list'); setWizardStep(0); navigate('/pages/' + createdId); }}>See the build log</Button>
            ) : null}
          </div>
        </div>
      )}

    </div>
  );

  // ═══════════════════════════════════════════════════════════════════
  // DETAIL VIEW
  // ═══════════════════════════════════════════════════════════════════

  if (view === 'detail' && selected) return (
    <div className="p-6 max-w-4xl mx-auto space-y-6">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="sm" onClick={() => { setView('list'); setDetailTab('overview'); navigate('/pages'); }} className="h-8 w-8 p-0">
            <HugeiconsIcon icon={ArrowLeft} className="h-4 w-4"  />
          </Button>
          <div className="flex items-center gap-3">
            <span className="h-14 w-14 rounded-2xl bg-muted/40 ring-1 ring-border/50 flex items-center justify-center shrink-0"><SiteFavicon src={selected.icon_data} fallback="site" size="xl" /></span>
          <div>
            <h1 className="text-2xl font-semibold text-foreground">{selected.name}</h1>
            <a href={`https://${selected.slug}.genofx.page`} target="_blank" className="text-xs text-foreground/80 hover:underline flex items-center gap-1">
              {selected.slug}.genofx.page <HugeiconsIcon icon={ExternalLink} className="h-3 w-3"  />
            </a>
          </div>
          </div>
        </div>
        <div className="flex gap-2">
          <Button size="sm" onClick={() => deploySite(selected.id)} className="gap-1.5">
            <HugeiconsIcon icon={Rocket} className="h-3.5 w-3.5"  /> Deploy
          </Button>
          <Button variant="destructive" size="sm" onClick={() => deleteSite(selected.id)}>
            Delete
          </Button>
        </div>
      </div>

      <SourceChips runtime="static" runtimeLabel="Static site" gitUrl={selected.git_url} branch={selected.branch} uploaded={!selected.git_url} />

      {/* Stats */}
      <div className="grid grid-cols-4 gap-3">
        <StatCard label="Status" value={selected.status || '—'} icon={Activity} accent={selected.status === 'live' ? 'text-green-500' : 'text-yellow-500'} />
        <StatCard label="Files" value={selected.file_count || 0} icon={Folder} accent="text-blue-500" />
        <StatCard label="Size" value={`${((selected.storage_bytes || 0) / (1024*1024)).toFixed(2)} MB`} icon={HardDrive} />
        <StatCard label="Last Deploy" value={selected.last_deployed_at ? new Date(selected.last_deployed_at).toLocaleDateString() : '—'} icon={Clock} />
      </div>

      {/* Tabs */}
      <div className="space-y-3">
        <Tabs value={detailTab} onValueChange={(v) => {
          const tab = v as 'overview' | 'deployments' | 'analytics' | 'edge-functions' | 'settings';
          setDetailTab(tab);
          if (tab === 'deployments') loadDeployments(selected.id);
          if (tab === 'analytics') loadAnalytics(selected.id);
          if (tab === 'edge-functions') loadEdgeFunctions(selected.id);
        }}>
          <DetailTabsList ariaLabel="Site sections" tabs={PAGES_TABS} />
        </Tabs>

        {/* Tab: Overview */}
        {detailTab === 'overview' && (
          <div className="space-y-4">
            {/* Domain badge */}
            <div className="flex items-center gap-3 px-4 py-3 rounded-xl ring-1 ring-border/60 bg-card">
              <HugeiconsIcon icon={Globe} className="h-4 w-4 text-muted-foreground"  />
              <code className="text-xs font-mono flex-1">{selected.slug}.genofx.page</code>
              {selected.custom_domain && (
                <span className="text-xs px-2 py-0.5 rounded-full bg-green-500/10 text-green-500 border border-green-500/20">
                  {selected.custom_domain}
                </span>
              )}
              <StatusBadge status={selected.status} />
            </div>

            {/* Build Config */}
            {selected.git_url && (
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <InfoTile label="Repository" value={selected.git_url.replace('https://github.com/', '')} mono />
                <InfoTile label="Branch" value={selected.branch || 'main'} mono />
                <InfoTile label="Build" value={selected.build_command || 'npm run build'} mono />
                <InfoTile label="Output" value={`${selected.output_dir || 'dist'}/`} mono />
              </div>
            )}

            {/* Quick Actions */}
            <div className="flex gap-2">
              <Button variant="outline" size="sm" className="gap-1.5" onClick={() => deploySite(selected.id)}>
                <HugeiconsIcon icon={Rocket} className="h-3.5 w-3.5"  /> Redeploy
              </Button>
              <Button variant="outline" size="sm" className="gap-1.5" asChild>
                <a href={`https://${selected.slug}.genofx.page`} target="_blank" rel="noopener">
                  <HugeiconsIcon icon={ExternalLink} className="h-3.5 w-3.5"  /> Open Site
                </a>
              </Button>
            </div>
          </div>
        )}

        {/* Tab: Deployments */}
        {detailTab === 'deployments' && (
          <div>
            {deploymentsLoading ? (
              <div className="flex items-center justify-center py-12">
                <div className="h-4 w-4 rounded-full border-2 border-primary border-t-transparent animate-spin" />
              </div>
            ) : deployments.length === 0 ? (
              <div className="text-center py-12">
                <HugeiconsIcon icon={Rocket} className="h-8 w-8 mx-auto text-muted-foreground/30 mb-2"  />
                <p className="text-sm text-muted-foreground">No deployments yet</p>
                <p className="text-xs text-muted-foreground/60 mt-1">Deploy your site to see history here.</p>
              </div>
            ) : (
              <div className="ring-1 ring-border/60 rounded-xl overflow-hidden">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-border/40 bg-muted/30">
                      <th className="px-4 py-2.5 text-left font-medium text-muted-foreground text-xs">Version</th>
                      <th className="px-4 py-2.5 text-left font-medium text-muted-foreground text-xs">Status</th>
                      <th className="px-4 py-2.5 text-left font-medium text-muted-foreground text-xs">Commit</th>
                      <th className="px-4 py-2.5 text-left font-medium text-muted-foreground text-xs">Deployed by</th>
                      <th className="px-4 py-2.5 text-left font-medium text-muted-foreground text-xs">Deployed</th>
                      <th className="px-4 py-2.5 text-right font-medium text-muted-foreground text-xs">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {deployments.map((dep: any) => (
                      <tr key={dep.id} className="border-b border-border/20 hover:bg-muted/10">
                        <td className="px-3 py-2 font-mono">
                          {dep.commit_sha?.slice(0, 7) || dep.id?.slice(0, 8) || '—'}
                          {dep.is_current && <span className="ml-2 text-[9px] px-1.5 py-0.5 rounded bg-green-500/10 text-green-500 font-sans">CURRENT</span>}
                        </td>
                        <td className="px-4 py-2.5">
                          {dep.status === 'live' || dep.status === 'active' || dep.status === 'success' ? (
                            <span className="inline-flex items-center gap-1 text-green-500"><HugeiconsIcon icon={CheckCircle2} className="h-3 w-3"  /> Live</span>
                          ) : dep.status === 'failure' || dep.status === 'failed' ? (
                            <span className="inline-flex items-center gap-1 text-red-400"><HugeiconsIcon icon={AlertCircle} className="h-3 w-3"  /> Failed</span>
                          ) : dep.status === 'in_progress' || dep.status === 'queued' || dep.status === 'building' ? (
                            <span className="inline-flex items-center gap-1 text-yellow-400"><HugeiconsIcon icon={Clock} className="h-3 w-3 animate-pulse"  /> {dep.status === 'queued' ? 'Queued' : dep.build_phase ? `${dep.build_phase[0].toUpperCase()}${dep.build_phase.slice(1)}…` : 'Building...'}</span>
                          ) : (
                            <span className="text-muted-foreground capitalize">{dep.status || '—'}</span>
                          )}
                        </td>
                        <td className="px-3 py-2 max-w-[280px]">
                          {dep.commit_message ? <span className="block truncate text-foreground/90">{dep.commit_message}</span> : <span className="text-muted-foreground">—</span>}
                          {dep.commit_author && <span className="block text-[10px] text-muted-foreground">{dep.commit_author}</span>}
                        </td>
                        <td className="px-3 py-2 text-muted-foreground">{dep.deployed_by || (dep.trigger_type === 'git-push' ? 'Push' : 'Manual deploy')}</td>
                        <td className="px-3 py-2 text-muted-foreground">
                          {dep.created_at ? new Date(dep.created_at).toLocaleString() : '—'}
                          {dep.build_id
                            ? <button type="button" onClick={() => setLogBuild(dep.build_id)} className="ml-2 text-foreground/80 hover:underline text-[10px]">logs</button>
                            : dep.github_run_url && <a href={dep.github_run_url} target="_blank" rel="noopener" className="ml-2 text-foreground/80 hover:underline text-[10px]">logs ↗</a>}
                        </td>
                        <td className="px-3 py-2 text-right whitespace-nowrap">
                          {dep.preview_url && (
                            <a href={dep.preview_url} target="_blank" rel="noopener" className="text-[10px] text-foreground/80 hover:underline mr-3">preview ↗</a>
                          )}
                          {['uploaded', 'success', 'live'].includes(dep.status) && !dep.is_current && selected && (
                            <button type="button" onClick={() => handleActivate(selected.id, dep.id)} className="text-[10px] text-muted-foreground hover:text-foreground underline">activate</button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* Tab: Analytics */}
        {detailTab === 'analytics' && (
          <div>
            {analyticsLoading ? (
              <div className="flex items-center justify-center py-12">
                <div className="h-4 w-4 rounded-full border-2 border-primary border-t-transparent animate-spin" />
              </div>
            ) : !analyticsData ? (
              <div className="text-center py-12">
                <HugeiconsIcon icon={Activity} className="h-8 w-8 mx-auto text-muted-foreground/30 mb-2"  />
                <p className="text-sm text-muted-foreground">No analytics data yet</p>
                <p className="text-xs text-muted-foreground/60 mt-1">Analytics data will appear once your site receives traffic.</p>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  <StatCard label="Page Views (24h)" value={analyticsData.pageviews_24h ?? 0} icon={Activity} accent="text-blue-500" />
                  <StatCard label="Unique Visitors" value={analyticsData.unique_visitors ?? 0} icon={Globe} accent="text-foreground/80" />
                  <StatCard label="Bandwidth (24h)" value={analyticsData.bandwidth_24h ? `${(analyticsData.bandwidth_24h / (1024*1024)).toFixed(1)} MB` : '0 MB'} icon={HardDrive} accent="text-green-500" />
                  <StatCard label="Avg Load Time" value={analyticsData.avg_load_ms ? `${analyticsData.avg_load_ms}ms` : '—'} icon={Clock} accent="text-orange-500" />
                </div>

                {/* Traffic timeline */}
                {analyticsData.timeline && analyticsData.timeline.length > 0 && (
                  <div className="ring-1 ring-border/60 rounded-xl p-4 bg-card">
                    <h4 className="text-xs font-medium text-muted-foreground mb-3 ">Traffic (last 7 days)</h4>
                    <div className="flex items-end gap-1 h-24">
                      {analyticsData.timeline.map((point: any, i: number) => {
                        const maxVal = Math.max(...analyticsData.timeline.map((p: any) => p.views || 0), 1);
                        const height = ((point.views || 0) / maxVal) * 100;
                        return (
                          <div key={i} className="flex-1 flex flex-col items-center gap-1">
                            <div className="w-full rounded-t bg-accent/40 hover:bg-accent/60 transition-colors" style={{ height: `${Math.max(height, 2)}%` }} title={`${point.views || 0} views`} />
                            <span className="text-xs text-muted-foreground/60">{point.label || ''}</span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Top pages */}
                {analyticsData.top_pages && analyticsData.top_pages.length > 0 && (
                  <div className="ring-1 ring-border/60 rounded-xl p-4 bg-card">
                    <h4 className="text-xs font-medium text-muted-foreground mb-3 ">Top Pages</h4>
                    <div className="space-y-2">
                      {analyticsData.top_pages.map((page: any, i: number) => (
                        <div key={i} className="flex items-center justify-between text-xs">
                          <span className="font-mono truncate max-w-[70%]">{page.path}</span>
                          <span className="text-muted-foreground font-mono">{page.views} views</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Tab: Edge Functions */}
        {detailTab === 'edge-functions' && (
          <div>
            {edgeFnLoading ? (
              <div className="flex items-center justify-center py-12">
                <div className="h-4 w-4 rounded-full border-2 border-primary border-t-transparent animate-spin" />
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="text-sm font-medium">Edge Functions</h4>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Serverless functions that run alongside your static site. They share your Functions compute quota.
                    </p>
                  </div>
                </div>

                {edgeFunctions.length === 0 ? (
                  <div className="border border-dashed border-border/60 rounded-xl p-8 text-center space-y-3">
                    <HugeiconsIcon icon={Zap} className="h-8 w-8 mx-auto text-muted-foreground/30"  />
                    <p className="text-sm text-muted-foreground">No edge functions yet</p>
                    <p className="text-xs text-muted-foreground/60 max-w-sm mx-auto">
                      Add a <code className="text-muted-foreground bg-accent/5 px-1 py-0.5 rounded">functions/</code> folder to your site's root to deploy edge functions.
                      Each file becomes an endpoint at <code className="text-muted-foreground bg-accent/5 px-1 py-0.5 rounded">/{selected.slug}/[filename]</code>.
                    </p>
                  </div>
                ) : (
                  <div className="ring-1 ring-border/60 rounded-xl overflow-hidden">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b border-border/40 bg-muted/30">
                          <th className="px-4 py-2.5 text-left font-medium text-muted-foreground text-xs">Function</th>
                          <th className="px-4 py-2.5 text-left font-medium text-muted-foreground text-xs">Route</th>
                          <th className="px-4 py-2.5 text-left font-medium text-muted-foreground text-xs">Invocations</th>
                          <th className="px-4 py-2.5 text-left font-medium text-muted-foreground text-xs">Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {edgeFunctions.map((fn: any) => (
                          <tr key={fn.id || fn.name} className="border-b border-border/20 hover:bg-muted/10">
                            <td className="px-3 py-2 font-mono font-medium">{fn.name}</td>
                            <td className="px-3 py-2 font-mono text-muted-foreground">/{fn.route || fn.name}</td>
                            <td className="px-3 py-2 font-mono text-muted-foreground">{fn.invocations ?? 0}</td>
                            <td className="px-4 py-2.5">
                              <span className={`text-xs font-medium px-1.5 py-0.5 rounded ${fn.status === 'active' ? 'bg-green-500/10 text-green-500' : 'bg-muted text-muted-foreground'}`}>
                                {fn.status || 'active'}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {/* How it works */}
                <div className="ring-1 ring-border/60 rounded-xl p-4 bg-card">
                  <h4 className="text-xs font-medium text-muted-foreground mb-2 ">How Edge Functions Work</h4>
                  <div className="space-y-2 text-xs text-muted-foreground">
                    <p>Create a <code className="text-muted-foreground bg-accent/5 px-1 py-0.5 rounded">functions/</code> directory in your site's root:</p>
                    <pre className="p-4 rounded-lg ring-1 ring-border/40 bg-zinc-950 text-zinc-300 font-mono text-xs whitespace-pre-wrap">{`my-site/
  index.html
  style.css
  functions/
    api.js        → /${selected.slug}/api
    hello.js      → /${selected.slug}/hello
    users/
      index.js    → /${selected.slug}/users`}</pre>
                    <p className="mt-2">Each function exports a handler:</p>
                    <pre className="p-4 rounded-lg ring-1 ring-border/40 bg-zinc-950 text-zinc-300 font-mono text-xs whitespace-pre-wrap">{`export default async function handler(request, env) {
  return new Response(JSON.stringify({ ok: true }), {
    headers: { "Content-Type": "application/json" }
  });
}`}</pre>
                    <p className="text-xs text-muted-foreground/60 mt-2">Edge functions share your Functions compute quota (free: 100K/mo, enterprise: 1M/mo).</p>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Tab: Settings */}
        {detailTab === 'settings' && (
          <div className="space-y-4">
            <AutoDeployCard service="pages" id={selected.id} hasRepo={!!selected.git_url} />
            <div className="rounded-xl ring-1 ring-border/60 bg-card p-4 space-y-2">
              <p className="text-xs font-semibold">Build source</p>
              <p className="text-[11px] text-muted-foreground">Who builds this site on every deploy. GitHub Actions builds run in your own repository's CI and post the result back.</p>
              <div className="flex gap-2">
                {(['genofx', 'ci'] as const).map(src => {
                  const active = (selected.build_source || 'genofx') === src;
                  return (
                    <button key={src} type="button" disabled={buildSourceBusy || active}
                      onClick={async () => {
                        setBuildSourceBusy(true);
                        const r = await authFetch(`/api/pages/sites/${selected.id}/build-source`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ source: src }) });
                        const d = await r.json().catch(() => ({}));
                        if (r.ok) { setSelected({ ...selected, build_source: src }); toast.success(src === 'ci' ? 'Builds now run in GitHub Actions' : 'Builds now run on GenofX'); }
                        else toast.error(d.error || 'Could not change the build source');
                        setBuildSourceBusy(false);
                      }}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium ring-1 ${active ? 'ring-accent bg-accent/10 text-foreground/80' : 'ring-border/60 text-muted-foreground hover:text-foreground'}`}>
                      {src === 'genofx' ? 'GenofX builder' : 'GitHub Actions (CI)'}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
              <InfoTile label="Site name" value={selected.name} />
              <InfoTile label="Slug" value={`${selected.slug}.genofx.page`} mono />
              <InfoTile label="Custom domain" value={selected.custom_domain || '—'} mono />
              <InfoTile label="Created" value={selected.created_at ? new Date(selected.created_at).toLocaleDateString() : '—'} />
              <InfoTile label="Source" value={selected.git_url ? 'Git' : 'Upload'} />
              <InfoTile label="Framework" value={<span className="inline-flex items-center gap-1.5">{(() => { const F = frameworkIcon(selected.framework); return <F.Icon className={`h-3.5 w-3.5 ${F.color}`} />; })()}{selected.framework || 'static'}</span>} />
            </div>

            {/* Custom domain */}
            <div className="p-4 rounded-xl ring-1 ring-border/60 bg-card">
              <CustomDomainPanel service="pages" refId={selected.id} />
            </div>

            {/* Danger zone */}
            <DangerZone
              description="Deleting a site removes all files and edge functions. This cannot be undone."
              actionLabel="Delete site"
              icon={Trash2}
              onAction={() => deleteSite(selected.id)}
            />
          </div>
        )}
      </div>
      <BuildLogDialog buildId={logBuild} title={`Build: ${selected.name}`} onClose={() => setLogBuild(null)} onDone={(b) => { loadDeployments(selected.id); loadSites(); b.status === 'success' ? toast.success(`${selected.name} is live`) : toast.error('Build failed: see the log'); }} />
    </div>
  );

  return null;
}

/**
 * The four stages from the real build phase: queued = Initializing, building = Building (clone and install run
 * inside that phase, so earlier stages show done), deploying = Deploying. A failed build marks the stage it reached.
 * The active stage's time comes from when its deployment row was created.
 */
function stagesFrom(d: any | null, startedAt: string): DeployStage[] {
  const keys: DeployStage['key'][] = ['initializing', 'cloning', 'building', 'deploying'];
  const status = d?.status || 'queued';
  const phase = d?.build_phase || (status === 'building' ? 'building' : 'queued');
  const reached = phase === 'deploying' || phase === 'verifying' ? 3 : phase === 'building' ? 2 : 0;
  return keys.map((key, i) => {
    let st: DeployStage['status'];
    if (status === 'success') st = 'done';
    else if (status === 'failed') st = i < reached ? 'done' : i === reached ? 'failed' : 'pending';
    else st = i < reached ? 'done' : i === reached ? 'active' : 'pending';
    return { key, status: st, started_at: st === 'active' || st === 'failed' ? startedAt : null, duration_ms: 0 };
  });
}

function deployMessage(d: any | null): string {
  if (!d) return 'Starting the build…';
  if (d.status === 'success') return 'Live. The site is serving.';
  if (d.status === 'failed') return d.error ? `The build failed: ${d.error}` : 'The build failed. Open the build log for the details.';
  if (d.build_phase === 'verifying') return 'Checking that the new version serves its pages, scripts and styles…';
  if (d.build_phase === 'deploying') return 'Publishing the site…';
  if (d.build_phase === 'building') return 'Building on GenofX. This takes a minute or two.';
  return 'Queued. Waiting for a build machine.';
}
