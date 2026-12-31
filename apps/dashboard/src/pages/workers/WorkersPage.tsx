/**
 * Functions — list and create. A function is a project from a Git repository: GenofX reads its wrangler config,
 * runs the build, and deploys it with its bindings, assets and crons.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { HugeiconsIcon } from '@hugeicons/react';
import { CodeIcon as Code2, Delete01Icon as Trash2, LinkSquare01Icon as ExternalLink, MoreVerticalIcon as MoreVertical, Rocket01Icon as Rocket, Settings01Icon as Settings, GitBranchIcon as GitBranch } from '@hugeicons/core-free-icons';
import { useAuthFetch } from '@/hooks/useAuthFetch';
import { useDialogs } from '@/components/dialogs/DialogsProvider';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { StatCard } from '@/components/StatCard';
import EmptyState from '@/components/EmptyState';
import { PageHeader, ResourceList, ResourceRow, SectionLabel } from '@/components/services/ResourceList';
import { ServiceHero } from '@/components/services/ServiceHero';
import { FrameworkIcon } from '@/components/services/FrameworkIcon';
import { FrameworkPicker } from '@/components/services/FrameworkPicker';
import { SiteFavicon } from '@/components/services/SiteFavicon';

// A function's language and framework. Auto reads them from the repository when it is created.
const LANGUAGE_OPTIONS = [
  { value: 'javascript', label: 'JavaScript' },
  { value: 'typescript', label: 'TypeScript' },
  { value: 'python', label: 'Python' },
];
const FUNCTION_FRAMEWORKS = [
  { value: 'hono', label: 'Hono' },
  { value: 'express', label: 'Express' },
  { value: 'fastify', label: 'Fastify' },
  { value: 'nestjs', label: 'NestJS' },
  { value: 'koa', label: 'Koa' },
  { value: 'none', label: 'No framework' },
];
import { WizardSteps } from '@/components/services/WizardSteps';
import { MultiRepoSelector, type RepoOption } from '@/components/services/MultiRepoSelector';
import { StatusBadge } from '@/components/services/StatusBadge';
import { repoLabel, workerFullUrl, timeAgo, type WorkerRow } from '@/components/workers/workerModel';

const IN_FLIGHT = ['building', 'deploying', 'queued', 'requeued'];

export default function WorkersPage() {
  const authFetch = useAuthFetch();
  const navigate = useNavigate();
  const { confirm } = useDialogs();
  const [rows, setRows] = useState<WorkerRow[] | null>(null);
  const [createOpen, setCreateOpen] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await authFetch('/api/functions');
      if (!r.ok) throw new Error(`Could not load functions (${r.status})`);
      const d = await r.json();
      setRows(d.functions || d.data || []);
    } catch (e: any) {
      setRows([]);
      toast.error(e.message);
    }
  }, [authFetch]);

  useEffect(() => { load(); }, [load]);

  const stats = useMemo(() => {
    const list = rows || [];
    return {
      total: list.length,
      active: list.filter((w) => w.status === 'active').length,
      building: list.filter((w) => IN_FLIGHT.includes(w.status)).length,
      failed: list.filter((w) => w.status === 'error').length,
    };
  }, [rows]);

  // While anything is building, refresh so the list shows the outcome.
  const anyBuilding = stats.building > 0;
  useEffect(() => {
    if (!anyBuilding) return;
    const t = setInterval(load, 6000);
    return () => clearInterval(t);
  }, [anyBuilding, load]);

  const remove = async (w: WorkerRow) => {
    if (!(await confirm({ title: `Delete ${w.name}?`, description: 'Its deployments and URL are removed. Bindings and their data are kept.', variant: 'danger', confirmText: 'Delete' }))) return;
    const r = await authFetch(`/api/functions/${w.id}`, { method: 'DELETE' });
    if (!r.ok) { toast.error('Could not delete the function'); return; }
    toast.success('Function deleted');
    load();
  };

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 p-6">
      <ServiceHero art="functions" title="Functions" />

      <PageHeader
        title="Functions"
        subtitle="Deploy projects from a Git repository. Builds, assets, bindings and crons come from the repository's wrangler config."
        actions={<Button onClick={() => setCreateOpen(true)}>Create function</Button>}
      />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label="Functions" value={stats.total} icon={Code2} />
        <StatCard label="Active" value={stats.active} color="text-green-500" />
        <StatCard label="Building" value={stats.building} color="text-amber-500" sub={stats.building ? 'Refreshing' : 'Idle'} />
        <StatCard label="Failed" value={stats.failed} color="text-red-400" sub={stats.failed ? 'Open to see the error' : 'None'} />
      </div>

      <SectionLabel>All functions</SectionLabel>

      {rows === null ? (
        <div className="grid gap-2"><Skeleton className="h-14 w-full" /><Skeleton className="h-14 w-full" /></div>
      ) : rows.length === 0 ? (
        <EmptyState
          icon={Code2}
          title="No functions yet"
          description="Connect a repository that has a wrangler.toml, wrangler.jsonc or a Worker project."
          actionLabel="Create your first function"
          onAction={() => setCreateOpen(true)}
        />
      ) : (
        <ResourceList>
          {rows.map((w) => (
            <ResourceRow
              key={w.id}
              iconNode={<SiteFavicon src={w.icon_data} fallback="code" />}
              title={w.name}
              meta={<span className="font-mono text-[0.9em]">{workerFullUrl(w)?.replace(/^https:\/\//, '') || repoLabel(w)}</span>}
              trailing={<span className="flex items-center gap-3"><StatusBadge status={w.status} /><span className="hidden md:inline">{timeAgo(w.updated_at || w.created_at)}</span></span>}
              onOpen={() => navigate(`/functions/${w.id}`)}
              actions={
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button type="button" aria-label={`Actions for ${w.name}`} className="inline-flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted/60 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                      <HugeiconsIcon icon={MoreVertical} className="h-4 w-4" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onSelect={() => navigate(`/functions/${w.id}`)}>
                      <HugeiconsIcon icon={Settings} className="mr-2 h-3.5 w-3.5" /> Open
                    </DropdownMenuItem>
                    {workerFullUrl(w) && (
                      <DropdownMenuItem onSelect={() => window.open(workerFullUrl(w) as string, '_blank', 'noopener')}>
                        <HugeiconsIcon icon={ExternalLink} className="mr-2 h-3.5 w-3.5" /> Open URL
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuItem onSelect={() => navigate(`/functions/${w.id}?tab=deployments`)}>
                      <HugeiconsIcon icon={Rocket} className="mr-2 h-3.5 w-3.5" /> Deployments
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem className="text-red-400 focus:text-red-400" onSelect={() => remove(w)}>
                      <HugeiconsIcon icon={Trash2} className="mr-2 h-3.5 w-3.5" /> Delete
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              }
            />
          ))}
        </ResourceList>
      )}

      <CreateFunctionDialog open={createOpen} onOpenChange={setCreateOpen} onCreated={(id) => navigate(`/functions/${id}`)} />
    </div>
  );
}

const STEPS = ['Repository', 'Configure', 'Review'];

function slugName(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50);
}

function CreateFunctionDialog({ open, onOpenChange, onCreated }: { open: boolean; onOpenChange: (v: boolean) => void; onCreated: (id: string) => void }) {
  const authFetch = useAuthFetch();
  const [step, setStep] = useState(0);
  const [repo, setRepo] = useState<RepoOption | null>(null);
  const [branch, setBranch] = useState('main');
  const [rootDir, setRootDir] = useState('');
  const [name, setName] = useState('');
  const [language, setLanguage] = useState('auto');
  const [frameworkChoice, setFrameworkChoice] = useState('auto');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Reset every time the popup opens, so a second create never shows the first one's answers.
  useEffect(() => {
    if (open) { setStep(0); setRepo(null); setBranch('main'); setRootDir(''); setName(''); setLanguage('auto'); setFrameworkChoice('auto'); setError(null); setBusy(false); }
  }, [open]);

  const pickRepo = (r: RepoOption) => {
    setRepo(r);
    setBranch(r.default_branch || 'main');
    setName(slugName(r.name || r.full_name.split('/').pop() || 'function'));
  };

  const nameOk = /^[a-z0-9][a-z0-9-]{0,49}$/.test(name);
  const canNext = step === 0 ? !!repo : step === 1 ? nameOk && branch.trim().length > 0 : true;

  const submit = async () => {
    if (!repo) return;
    setBusy(true);
    setError(null);
    try {
      // the name is checked when the user clicks Create: a name already in use would overwrite that function
      const c = await authFetch(`/api/functions/check-name?name=${encodeURIComponent(name)}`);
      const cd = await c.json().catch(() => ({ available: false, reason: 'Could not check the name. Try again.' }));
      if (!cd.available) { setError(cd.reason); return; }
      const r = await authFetch('/api/functions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          runtime: 'javascript',
          gitUrl: repo.clone_url || repo.html_url,
          branch: branch.trim() || 'main',
          rootDir: rootDir.trim() || null,
          language,
          framework: frameworkChoice,
        }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok && r.status !== 201) throw new Error(d.error || `Could not create the function (${r.status})`);
      toast.success('Build started');
      onCreated(d.function.id);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-muted/40 ring-1 ring-border/50">
              <HugeiconsIcon icon={Code2} className="h-4 w-4 text-[hsl(var(--brand))]" />
            </span>
            <div className="grid gap-0.5">
              <DialogTitle>Create function</DialogTitle>
              <DialogDescription>GenofX clones the repository, runs its build and deploys it with the bindings from its wrangler config.</DialogDescription>
            </div>
          </div>
          <WizardSteps steps={STEPS} current={step} />
        </DialogHeader>

        {step === 0 && (
          <div className="grid gap-4">
            <div className="grid gap-1.5">
              <Label>Repository</Label>
              <MultiRepoSelector value={repo?.full_name} onSelect={pickRepo} placeholder="Choose a GitHub or GitLab repository" />
              <p className="text-xs text-muted-foreground">Connect GitHub or GitLab from the selector if your repository is not listed.</p>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5">
                <Label htmlFor="fn-branch">Branch</Label>
                <Input id="fn-branch" value={branch} onChange={(e) => setBranch(e.target.value)} />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="fn-root">Root directory <span className="text-muted-foreground">(optional)</span></Label>
                <Input id="fn-root" placeholder="apps/web" value={rootDir} onChange={(e) => setRootDir(e.target.value)} />
              </div>
            </div>
          </div>
        )}

        {step === 1 && (
          <div className="grid gap-4">
            <div className="grid gap-1.5">
              <Label htmlFor="fn-name">Name</Label>
              <Input id="fn-name" value={name} onChange={(e) => setName(slugName(e.target.value))} aria-invalid={!!name && !nameOk} />
              {!!name && !nameOk
                ? <p className="text-xs text-red-400">Use lowercase letters, digits and dashes.</p>
                : <p className="text-xs text-muted-foreground">Your public URL is built from this name.</p>}
            </div>
            <div className="grid gap-2">
              <Label>Language</Label>
              <FrameworkPicker value={language} onChange={setLanguage} options={LANGUAGE_OPTIONS} columns={3}
                autoHint="From the repository" detectedLabel={null}
                renderIcon={(v) => <FrameworkIcon framework={v} fallback="code" className="h-6 w-6" />} />
            </div>
            <div className="grid gap-2">
              <Label>Framework</Label>
              <FrameworkPicker value={frameworkChoice} onChange={setFrameworkChoice} options={FUNCTION_FRAMEWORKS} columns={3}
                autoHint="From the dependencies" detectedLabel={null}
                renderIcon={(v) => (v === 'none' ? <span className="text-xs text-muted-foreground">none</span> : <FrameworkIcon framework={v} fallback="code" className="h-6 w-6" />)} />
            </div>
            <div className="rounded-xl bg-card/20 p-4 ring-1 ring-border/50">
              <p className="text-sm font-medium">What GenofX reads from the repository</p>
              <ul className="mt-2 grid gap-1.5 text-sm text-muted-foreground">
                <li>The wrangler config: <span className="font-mono text-[0.9em]">wrangler.toml</span>, <span className="font-mono text-[0.9em]">wrangler.jsonc</span> or <span className="font-mono text-[0.9em]">wrangler.json</span> at the root directory.</li>
                <li>The build: the config's build command, or <span className="font-mono text-[0.9em]">npm run build</span> when the project has one.</li>
                <li>Bindings (D1, KV, R2, queues), static assets and crons from that config.</li>
              </ul>
            </div>
          </div>
        )}

        {step === 2 && repo && (
          <div className="grid gap-3">
            <dl className="grid gap-3 rounded-xl bg-card/20 p-4 ring-1 ring-border/50 sm:grid-cols-2">
              <div><dt className="text-xs text-muted-foreground">Name</dt><dd className="text-sm font-medium">{name}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Repository</dt><dd className="text-sm font-medium">{repo.full_name}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Branch</dt><dd className="text-sm font-medium">{branch || 'main'}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Root directory</dt><dd className="text-sm font-medium">{rootDir || 'Repository root'}</dd></div>
            </dl>
            <p className="flex items-center gap-2 text-xs text-muted-foreground">
              <HugeiconsIcon icon={GitBranch} className="h-3.5 w-3.5" /> Every push to {branch || 'main'} can be rebuilt from the function's page.
            </p>
          </div>
        )}

        {error && <p role="alert" className="text-sm text-red-400">{error}</p>}

        <DialogFooter>
          {step > 0 ? <Button variant="outline" onClick={() => setStep(step - 1)} disabled={busy}>Back</Button> : <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>}
          {step < 2
            ? <Button onClick={() => setStep(step + 1)} disabled={!canNext}>Next</Button>
            : <Button onClick={submit} disabled={busy || !repo}>{busy ? 'Starting build…' : 'Create and deploy'}</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
