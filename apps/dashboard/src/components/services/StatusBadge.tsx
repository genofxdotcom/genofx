/**
 * StatusBadge — color-coded status pill with a traffic-light dot.
 *   • green  (solid)    → live / running / success
 *   • yellow (spinning) → provisioning / building / deploying / queued
 *   • red    (solid)    → failed / error
 *   • grey   (solid)    → sleeping / paused / idle / stopped
 */

interface StatusBadgeProps {
  status: string;
  size?: 'sm' | 'md';
  /** Optional current activity (e.g. "Pulling image") shown next to a building state. */
  activity?: string | null;
}

type Tone = 'green' | 'yellow' | 'red' | 'grey' | 'blue';

const TONE: Record<string, Tone> = {
  active: 'green',
  live: 'green',
  running: 'green',
  completed: 'green',
  success: 'green',
  provisioning: 'yellow',
  building: 'yellow',
  deploying: 'yellow',
  queued: 'yellow',
  migrating: 'yellow',
  failed: 'red',
  deploy_failed: 'red',
  build_failed: 'red',
  created: 'grey',
  awaiting_upload: 'grey',
  ci: 'grey',
  crashed: 'red',
  unhealthy: 'red',
  error: 'red',
  sleeping: 'grey',
  idle: 'grey',
  paused: 'grey',
  stopped: 'grey',
  cancelled: 'grey',
};

const PILL: Record<Tone, string> = {
  green: 'bg-green-500/10 text-green-500',
  yellow: 'bg-yellow-500/10 text-yellow-600',
  red: 'bg-red-500/10 text-red-500',
  grey: 'bg-muted text-muted-foreground',
  blue: 'bg-blue-500/10 text-blue-500',
};

const DOT: Record<Tone, string> = {
  green: 'bg-green-500',
  yellow: 'bg-yellow-500',
  red: 'bg-red-500',
  grey: 'bg-muted-foreground/50',
  blue: 'bg-blue-500',
};

export function StatusBadge({ status, size = 'sm', activity }: StatusBadgeProps) {
  const tone = TONE[status] || 'grey';
  const spinning = tone === 'yellow';
  const sizeClass = size === 'sm' ? 'text-[10px] px-1.5 py-0.5' : 'text-xs px-2 py-0.5';
  const NAMES: Record<string, string> = { unhealthy: 'not responding', crashed: 'crashed', deploy_failed: 'deploy failed', awaiting_upload: 'no build yet', ci: 'built by CI', created: 'not deployed' };
  const label = activity && spinning ? activity : (NAMES[status] || status);

  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full font-medium capitalize ${PILL[tone]} ${sizeClass}`}>
      <span className="relative inline-flex h-2 w-2 shrink-0">
        {spinning && (
          <span className={`absolute inline-flex h-full w-full rounded-full opacity-60 animate-ping ${DOT[tone]}`} />
        )}
        <span className={`relative inline-flex h-2 w-2 rounded-full ${DOT[tone]}`} />
      </span>
      {label}
    </span>
  );
}
