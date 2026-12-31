/**
 * DeployStageBar — Cloudflare-style horizontal progress bar for a deployment, divided into
 * four parts: Initializing → Cloning → Building → Deploying.
 *
 *  - done     solid green
 *  - active   amber, animated stripes, live elapsed timer
 *  - pending  muted
 *  - skipped  hatched muted (e.g. "Building" for a prebuilt Docker image)
 *  - failed   red
 *
 * Stages come from the backend reconciler (hosting_deployments.stages), derived from the
 * real timestamped build log. If none exist yet (just created) it renders the first stage
 * as active so the bar is never empty.
 */
import { useEffect, useState } from 'react';

export interface DeployStage {
  key: 'initializing' | 'cloning' | 'building' | 'deploying';
  status: 'done' | 'active' | 'pending' | 'skipped' | 'failed';
  started_at: string | null;
  duration_ms: number;
}

const LABELS: Record<DeployStage['key'], string> = {
  initializing: 'Initializing',
  cloning: 'Cloning',
  building: 'Building',
  deploying: 'Deploying',
};
const KEYS: DeployStage['key'][] = ['initializing', 'cloning', 'building', 'deploying'];

export function fmtDuration(ms: number): string {
  const s = Math.round(ms / 1000);
  if (s < 1) return ms > 0 ? '<1s' : '0s';
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const r = s % 60;
  return r ? `${m}m ${r}s` : `${m}m`;
}

const BAR: Record<DeployStage['status'], string> = {
  done: 'bg-emerald-500',
  active: 'bg-amber-500 animate-pulse',
  pending: 'bg-muted-foreground/15',
  skipped: 'bg-[repeating-linear-gradient(135deg,transparent,transparent_4px,hsl(var(--muted-foreground)/0.18)_4px,hsl(var(--muted-foreground)/0.18)_8px)] bg-muted-foreground/10',
  failed: 'bg-red-500',
};
const TEXT: Record<DeployStage['status'], string> = {
  done: 'text-foreground',
  active: 'text-amber-500',
  pending: 'text-muted-foreground/60',
  skipped: 'text-muted-foreground/50',
  failed: 'text-red-500',
};

export function DeployStageBar({ stages, size = 'md' }: { stages?: DeployStage[] | null; size?: 'sm' | 'md' }) {
  const list: DeployStage[] = stages && stages.length === 4
    ? stages
    : KEYS.map((key, i) => ({ key, status: i === 0 ? 'active' : 'pending', started_at: null, duration_ms: 0 }) as DeployStage);

  // Tick once a second while a stage is active so its timer counts up live.
  const anyActive = list.some(s => s.status === 'active');
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!anyActive) return;
    const t = setInterval(() => setTick(n => n + 1), 1000);
    return () => clearInterval(t);
  }, [anyActive]);

  const duration = (s: DeployStage): string => {
    if (s.status === 'skipped') return 'Skipped';
    if (s.status === 'pending') return '—';
    if (s.status === 'active') return s.started_at ? fmtDuration(Date.now() - new Date(s.started_at).getTime()) : '…';
    return fmtDuration(s.duration_ms);
  };

  // Space follows time: a waiting step keeps the default width (1); a step that is running or has finished
  // grows with its time, up to 4x the default (a 60 s step gets the extra room). Steps that have not started yet
  // stay at the default until their turn.
  const weightOf = (s: DeployStage): number => {
    if (s.status === 'pending' || s.status === 'skipped') return 1;
    const ms = s.status === 'active'
      ? (s.started_at ? Math.max(0, Date.now() - new Date(s.started_at).getTime()) : 0)
      : s.duration_ms || 0;
    return 1 + Math.min(3, ms / 20000);
  };

  const h = size === 'sm' ? 'h-1.5' : 'h-2';
  return (
    <div className="flex items-start gap-1.5" role="list" aria-label="Deployment progress">
      {list.map((s) => (
        <div key={s.key} role="listitem" className="min-w-0 transition-[flex-grow] duration-500 ease-out" style={{ flexGrow: weightOf(s), flexBasis: 0 }} aria-label={`${LABELS[s.key]}: ${s.status}`}>
          <div className={`${h} w-full rounded-full ${BAR[s.status]}`} />
          <div className={`mt-1.5 flex items-baseline justify-between gap-1 ${size === 'sm' ? 'text-[10px]' : 'text-xs'}`}>
            <span className={`font-medium truncate ${TEXT[s.status]}`}>{LABELS[s.key]}</span>
            <span className="text-muted-foreground tabular-nums shrink-0">{duration(s)}</span>
          </div>
        </div>
      ))}
    </div>
  );
}
