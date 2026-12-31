import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Rocket01Icon, GitBranchIcon, CheckmarkCircle02Icon, Cancel01Icon } from '@hugeicons/core-free-icons';
import { HugeiconsIcon } from '@hugeicons/react';
import { Button } from '@/components/ui/button';
import { useAuthFetch } from '@/hooks/useAuthFetch';

type Service = 'pages' | 'functions' | 'hosting';
type State = { enabled: boolean; repo?: string; branch?: string; last?: { sha: string; status: string; message: string; at: string } | null };

/**
 * Deploy on push: one card for every service. Turning it on registers a push webhook on the repository;
 * each commit then deploys, and the commit shows "Building on GenofX" and then success or failure.
 */
export function AutoDeployCard({ service, id, hasRepo }: { service: Service; id: string; hasRepo: boolean }) {
  const authFetch = useAuthFetch();
  const [state, setState] = useState<State | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const r = await authFetch(`/api/git-deploy/${service}/${id}`).catch(() => null);
    if (r && r.ok) setState(await r.json());
  }, [authFetch, service, id]);

  useEffect(() => { if (hasRepo) load(); }, [hasRepo, load]);
  // while a build is pending, poll the status so the card shows the result without a reload
  useEffect(() => {
    if (state?.last?.status !== 'pending') return;
    const t = setInterval(load, 4000);
    return () => clearInterval(t);
  }, [state?.last?.status, load]);

  if (!hasRepo) return null;

  const toggle = async () => {
    setBusy(true);
    try {
      const r = await authFetch(`/api/git-deploy/${service}/${id}`, { method: state?.enabled ? 'DELETE' : 'POST' });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { toast.error(d.error || 'Could not change deploy on push'); return; }
      setState(d);
      toast.success(d.enabled ? 'Deploy on push is on' : 'Deploy on push is off');
    } finally { setBusy(false); }
  };

  const last = state?.last;
  const pending = last?.status === 'pending';
  return (
    <div className="rounded-xl ring-1 ring-border/60 bg-card p-4 space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-1">
          <p className="text-xs font-semibold flex items-center gap-1.5">
            <HugeiconsIcon icon={Rocket01Icon} size={14} className="text-primary" /> Deploy on push
          </p>
          <p className="text-[11px] text-muted-foreground">
            Every push to <span className="font-mono">{state?.branch || 'the branch'}</span>{state?.repo ? <> in <span className="font-mono">{state.repo}</span></> : null} deploys automatically. The commit shows the build on GitHub.
          </p>
        </div>
        <Button size="sm" variant={state?.enabled ? 'outline' : 'default'} disabled={busy} onClick={toggle}>
          {state?.enabled ? 'Turn off' : 'Turn on'}
        </Button>
      </div>
      {state?.enabled && (
        <div className="rounded-lg ring-1 ring-border/60 bg-background/40 px-3 py-2 flex items-center gap-2 text-[11px]">
          {pending ? (
            <span className="size-3 rounded-full border-2 border-primary border-t-transparent animate-spin" aria-hidden />
          ) : last?.status === 'success' ? (
            <HugeiconsIcon icon={CheckmarkCircle02Icon} size={14} className="text-emerald-400" />
          ) : last?.status === 'failure' ? (
            <HugeiconsIcon icon={Cancel01Icon} size={14} className="text-rose-400" />
          ) : (
            <HugeiconsIcon icon={GitBranchIcon} size={14} className="text-muted-foreground" />
          )}
          <span className="truncate">
            {!last ? 'Waiting for the next push.'
              : pending ? 'Building on GenofX…'
              : last.status === 'success' ? `Deployed ${last.sha.slice(0, 7)}`
              : last.status === 'failure' ? `Failed ${last.sha.slice(0, 7)}: ${last.message}`
              : `${last.status} ${last.sha.slice(0, 7)}`}
          </span>
        </div>
      )}
    </div>
  );
}
