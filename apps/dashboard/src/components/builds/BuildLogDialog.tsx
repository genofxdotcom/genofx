/**
 * BuildLogDialog: the live log of one GenofX build (Pages site or Function), read from OUR build service
 * (GET /api/build/builds/:id). Polls every 2.5 s until the build ends; shows the phase, commit, duration and the log.
 */
import { useEffect, useRef, useState } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useAuthFetch } from '@/hooks/useAuthFetch';

export interface BuildInfo { id: string; status: string; phase?: string | null; logs?: string | null; error?: string | null; commit_sha?: string | null; duration_seconds?: number | null; capacity?: string | null; branch?: string | null }
const PHASES = ['cloning', 'installing', 'building', 'uploading', 'deploying'];
// eslint-disable-next-line no-control-regex
const stripAnsi = (s: string) => s.replace(/\u001b\[[0-9;]*[A-Za-z]/g, '');

export function BuildLogDialog({ buildId, title, onClose, onDone }: { buildId: string | null; title?: string; onClose: () => void; onDone?: (b: BuildInfo) => void }) {
  const authFetch = useAuthFetch();
  const [build, setBuild] = useState<BuildInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const logRef = useRef<HTMLPreElement>(null);
  const doneRef = useRef(false);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  useEffect(() => {
    if (!buildId) return;
    setBuild(null); setError(null); doneRef.current = false;
    let alive = true; let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      try {
        const r = await authFetch(`/api/build/builds/${buildId}`);
        const d = await r.json().catch(() => ({}));
        if (!alive) return;
        if (!r.ok) { setError(d.error || 'Could not load the build'); return; }
        setBuild(d.build);
        const ended = ['success', 'failed'].includes(d.build.status) && d.build.phase !== 'deploying';
        if (ended && !doneRef.current) { doneRef.current = true; onDoneRef.current?.(d.build); }
        if (!ended) timer = setTimeout(tick, 2500);
      } catch { if (alive) timer = setTimeout(tick, 4000); }
    };
    tick();
    return () => { alive = false; clearTimeout(timer); };
  }, [buildId, authFetch]);

  useEffect(() => { if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight; }, [build?.logs]);

  const phase = build?.status === 'success' ? 'done' : build?.status === 'failed' ? 'failed' : (build?.phase || 'queued');
  const at = PHASES.indexOf(phase);
  return (
    <Dialog open={!!buildId} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-3xl grid-cols-[minmax(0,1fr)]">
        <DialogHeader>
          <DialogTitle>{title || 'Build log'}</DialogTitle>
          <DialogDescription>
            {build ? <>Built by GenofX{build.capacity ? ` on ${build.capacity === 'spot' ? 'Spot' : 'on-demand'} capacity` : ''}{build.branch ? ` · ${build.branch}` : ''}{build.commit_sha ? ` · ${build.commit_sha}` : ''}{build.duration_seconds ? ` · ${build.duration_seconds}s` : ''}</> : 'Loading…'}
          </DialogDescription>
        </DialogHeader>
        <ol className="flex flex-wrap items-center gap-1.5 text-[11px]" aria-label="Build phases">
          {PHASES.map((p, i) => {
            const state = phase === 'done' ? 'done' : phase === 'failed' ? (i <= Math.max(0, at) ? 'failed' : 'todo') : i < at ? 'done' : i === at ? 'now' : 'todo';
            return (
              <li key={p} className={`rounded-md px-2 py-0.5 ring-1 capitalize ${state === 'done' ? 'ring-emerald-500/40 text-emerald-600 dark:text-emerald-400' : state === 'now' ? 'ring-accent/50 text-foreground/80 animate-pulse' : state === 'failed' ? 'ring-red-500/40 text-red-600 dark:text-red-400' : 'ring-border text-muted-foreground'}`}>{p}</li>
            );
          })}
          <li className={`ml-auto text-xs font-medium ${build?.status === 'success' ? 'text-emerald-600 dark:text-emerald-400' : build?.status === 'failed' ? 'text-red-600 dark:text-red-400' : 'text-muted-foreground'}`} aria-live="polite">
            {build?.status === 'success' && phase === 'done' ? 'Live' : build?.status === 'failed' ? 'Failed' : 'Running…'}
          </li>
        </ol>
        {(build?.error || error) && <p className="text-xs text-red-600 dark:text-red-400" role="alert">{build?.error || error}</p>}
        <pre ref={logRef} className="h-80 overflow-auto rounded-lg ws-inset p-3 text-[11px] leading-relaxed font-mono whitespace-pre-wrap break-words" aria-label="Log output">
          {build?.logs ? stripAnsi(build.logs) : 'Waiting for the builder to start…'}
        </pre>
      </DialogContent>
    </Dialog>
  );
}
