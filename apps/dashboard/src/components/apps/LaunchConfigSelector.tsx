/**
 * LaunchConfigSelector — Resource tier, launch mode, and co-location picker
 *
 * Three modes:
 *   now       — launch immediately (default)
 *   schedule  — schedule for later / recurring / always-on (Enterprise only)
 *   coloc     — run on an existing live Fargate instance (Enterprise only)
 */
import { HugeiconsIcon } from '@hugeicons/react';
import { Calendar01Icon as Calendar, Delete01Icon as Trash2, ElectricHomeIcon as Zap, InformationCircleIcon as Info, LayerIcon as Layers, LockIcon as Lock, PlusSignIcon as Plus } from '@hugeicons/core-free-icons';
import { useState, useEffect } from 'react';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { useAuthFetch } from '@/hooks/useAuthFetch';

// ─── Types ────────────────────────────────────────────────────────────────────

export interface ResourceTier {
  id: string;
  label: string;
  cpu: number;
  memory: number;
  plans: string[];
  default?: boolean;
}

export interface RunningInstance {
  session_id: string;
  software_slug: string;
  app_name: string;
  icon_url: string;
  cpu_units: number;
  memory_mb: number;
  started_at: string;
  used_ports: number[];
  coloc_apps: { software_slug: string; container_port: number }[];
}

export type LaunchMode = 'now' | 'schedule' | 'coloc';
export type ScheduleType = 'once' | 'daily' | 'weekly' | 'always_on';

export interface ScheduleConfig {
  scheduleType: ScheduleType;
  runAt?: string;        // ISO datetime for 'once'
  cronExpr?: string;     // for daily/weekly
  maxRuntimeMin?: number;
}

export interface CoLocConfig {
  hostSessionId: string;
  overridePort?: number;
}

export interface LaunchConfig {
  mode: LaunchMode;
  tierId: string;
  cpu: number;
  memory: number;
  schedule?: ScheduleConfig;
  coloc?: CoLocConfig;
}

// ─── Constants ────────────────────────────────────────────────────────────────

export const RESOURCE_TIERS: ResourceTier[] = [
  { id: 'xs', label: '0.5 GB / 0.25 vCPU', cpu: 256,  memory: 512,  plans: ['free', 'enterprise'] },
  { id: 'sm', label: '1 GB / 0.5 vCPU',    cpu: 512,  memory: 1024, plans: ['free', 'enterprise'], default: true },
  { id: 'md', label: '2 GB / 1 vCPU',       cpu: 1024, memory: 2048, plans: ['enterprise'] },
  { id: 'lg', label: '4 GB / 2 vCPU',       cpu: 2048, memory: 4096, plans: ['enterprise'] },
  { id: 'xl', label: '8 GB / 4 vCPU',       cpu: 4096, memory: 8192, plans: ['enterprise'] },
];

// $/hr at each tier (based on $0.07/unit reference at 1GB/0.5vCPU)
export const TIER_RATES: Record<number, number> = {
  512:  0.035,
  1024: 0.07,
  2048: 0.14,
  4096: 0.28,
  8192: 0.56,
};

const SCHEDULE_TYPE_LABELS: Record<ScheduleType, string> = {
  once:      'Run once',
  daily:     'Daily (cron)',
  weekly:    'Weekly (cron)',
  always_on: 'Always on',
};

// ─── Props ────────────────────────────────────────────────────────────────────

interface LaunchConfigSelectorProps {
  tier: 'free' | 'enterprise';
  value: LaunchConfig;
  onChange: (config: LaunchConfig) => void;
}

// ─── Component ────────────────────────────────────────────────────────────────

export function LaunchConfigSelector({ tier, value, onChange }: LaunchConfigSelectorProps) {
  const [instances, setInstances] = useState<RunningInstance[]>([]);
  const [loadingInstances, setLoadingInstances] = useState(false);
  const authFetch = useAuthFetch();

  const isEnterprise = tier === 'enterprise';

  // Fetch running instances when switching to coloc mode
  useEffect(() => {
    if (value.mode === 'coloc' && instances.length === 0) {
      setLoadingInstances(true);
      authFetch('/api/software/running-instances')
        .then(r => r.ok ? r.json() : { instances: [] })
        .then(d => setInstances(d.instances || []))
        .catch(() => {})
        .finally(() => setLoadingInstances(false));
    }
  }, [value.mode, authFetch]);

  function setMode(mode: LaunchMode) {
    onChange({ ...value, mode });
  }

  function setTier(t: ResourceTier) {
    onChange({ ...value, tierId: t.id, cpu: t.cpu, memory: t.memory });
  }

  function setSchedule(patch: Partial<ScheduleConfig>) {
    onChange({ ...value, schedule: { ...value.schedule, scheduleType: 'once', ...patch } });
  }

  function setColoc(patch: Partial<CoLocConfig>) {
    onChange({ ...value, coloc: { hostSessionId: '', ...value.coloc, ...patch } });
  }

  // Locked tiers for free users
  const availTiers = RESOURCE_TIERS.filter(t => isEnterprise || t.plans.includes(tier));
  const lockedTiers = isEnterprise ? [] : RESOURCE_TIERS.filter(t => !t.plans.includes(tier));

  return (
    <div className="space-y-4">
      {/* ── Mode tabs ── */}
      <div>
        <label className="text-xs font-medium text-muted-foreground block mb-2">Launch mode</label>
        <div className="flex gap-1.5">
          {([
            { id: 'now',      icon: Zap,      label: 'Launch now', locked: false },
            { id: 'schedule', icon: Calendar,  label: 'Schedule',  locked: !isEnterprise },
            { id: 'coloc',    icon: Layers,    label: 'Join instance', locked: !isEnterprise },
          ] as const).map(m => (
            <button
              key={m.id}
              type="button"
              disabled={m.locked}
              onClick={() => !m.locked && setMode(m.id as LaunchMode)}
              title={m.locked ? 'Enterprise only' : undefined}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs transition-all flex-1 justify-center ${
                value.mode === m.id
                  ? 'border-primary bg-primary/10 text-foreground font-medium'
                  : m.locked
                  ? 'border-border/20 text-muted-foreground/30 cursor-not-allowed'
                  : 'border-border/50 hover:border-border hover:bg-muted/30 text-muted-foreground'
              }`}
            >
              <HugeiconsIcon icon={m.icon} className="h-3 w-3" />
              {m.label}
              {m.locked && <HugeiconsIcon icon={Lock} className="h-2.5 w-2.5 ml-auto"  />}
            </button>
          ))}
        </div>
      </div>

      {/* ── Resource tier (shown for 'now' and 'schedule' modes) ── */}
      {value.mode !== 'coloc' && (
        <div>
          <label className="text-xs font-medium text-muted-foreground block mb-2">Resources</label>
          {!isEnterprise && (
            <p className="text-[11px] text-muted-foreground/60 mb-2">
              Free: 1 hr/day, 1 GB max. <a href="/settings?tab=billing" className="underline text-foreground/80">Get more →</a>
            </p>
          )}
          <div className="grid grid-cols-3 gap-1.5">
            {availTiers.map((t) => (
              <button
                key={t.id}
                type="button"
                disabled={!t.plans.includes(tier)}
                onClick={() => setTier(t)}
                className={`flex flex-col items-center gap-0.5 px-2 py-2 rounded-lg border text-xs transition-all ${
                  value.tierId === t.id
                    ? 'border-primary bg-primary/10 text-foreground font-medium'
                    : 'border-border/50 hover:border-border hover:bg-muted/30 text-muted-foreground'
                }`}
              >
                <span className="font-medium text-[11px]">{t.label.split(' / ')[0]}</span>
                <span className="text-[9px] text-muted-foreground/70">{t.label.split(' / ')[1]}</span>
                <span className="text-[9px] text-muted-foreground/50 mt-0.5">
                  ${TIER_RATES[t.memory]}/hr
                </span>
              </button>
            ))}
            {lockedTiers.map((t) => (
              <button key={t.id} type="button" disabled
                className="flex flex-col items-center gap-0.5 px-2 py-2 rounded-lg border border-border/20 text-xs text-muted-foreground/30 cursor-not-allowed">
                <span className="text-[11px]">{t.label.split(' / ')[0]}</span>
                <HugeiconsIcon icon={Lock} className="h-3 w-3 mt-0.5"  />
              </button>
            ))}
          </div>
        </div>
      )}

      {/* ── Schedule config ── */}
      {value.mode === 'schedule' && (
        <div className="space-y-3 p-3 rounded-xl border border-border/50 bg-muted/10">
          <div>
            <label className="text-[11px] font-medium text-muted-foreground block mb-1.5">Schedule type</label>
            <Select
              value={value.schedule?.scheduleType || 'once'}
              onValueChange={v => setSchedule({ scheduleType: v as ScheduleType })}
            >
              <SelectTrigger className="h-8 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.entries(SCHEDULE_TYPE_LABELS) as [ScheduleType, string][]).map(([k, label]) => (
                  <SelectItem key={k} value={k} className="text-xs">{label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {value.schedule?.scheduleType === 'once' && (
            <div>
              <label className="text-[11px] font-medium text-muted-foreground block mb-1.5">Run at (UTC)</label>
              <Input
                type="datetime-local"
                className="h-8 text-xs"
                value={value.schedule?.runAt?.slice(0, 16) || ''}
                onChange={e => setSchedule({ runAt: new Date(e.target.value).toISOString() })}
              />
            </div>
          )}

          {(value.schedule?.scheduleType === 'daily' || value.schedule?.scheduleType === 'weekly') && (
            <div>
              <label className="text-[11px] font-medium text-muted-foreground block mb-1">
                Cron expression (UTC)
              </label>
              <Input
                placeholder={value.schedule.scheduleType === 'daily' ? '0 9 * * *' : '0 9 * * 1'}
                className="h-8 text-xs font-mono"
                value={value.schedule?.cronExpr || ''}
                onChange={e => setSchedule({ cronExpr: e.target.value })}
              />
              <p className="text-[10px] text-muted-foreground/60 mt-1">
                {value.schedule.scheduleType === 'daily'
                  ? 'Example: 0 9 * * * = every day at 09:00 UTC'
                  : 'Example: 0 9 * * 1 = every Monday at 09:00 UTC'}
              </p>
            </div>
          )}

          {value.schedule?.scheduleType === 'always_on' && (
            <div className="flex items-start gap-2 p-2 rounded-lg bg-amber-500/10 border border-amber-500/20">
              <HugeiconsIcon icon={Info} className="h-3.5 w-3.5 text-amber-500 mt-0.5 flex-shrink-0"  />
              <p className="text-[11px] text-amber-700 dark:text-amber-300">
                Always-on keeps your app running 24/7 and auto-restarts if stopped.
                Compute units will be consumed continuously.
              </p>
            </div>
          )}

          <div>
            <label className="text-[11px] font-medium text-muted-foreground block mb-1.5">Max runtime (min, optional)</label>
            <Input
              type="number"
              min={1}
              max={480}
              placeholder="e.g. 60"
              className="h-8 text-xs"
              value={value.schedule?.maxRuntimeMin || ''}
              onChange={e => setSchedule({ maxRuntimeMin: e.target.value ? parseInt(e.target.value) : undefined })}
            />
          </div>
        </div>
      )}

      {/* ── Co-location config ── */}
      {value.mode === 'coloc' && (
        <div className="space-y-3 p-3 rounded-xl border border-border/50 bg-muted/10">
          <p className="text-[11px] text-muted-foreground">
            Run this app inside an existing Fargate task. The host task restarts with both containers.
            Both apps share CPU and RAM — you are responsible for performance.
          </p>

          {loadingInstances ? (
            <p className="text-xs text-muted-foreground animate-pulse">Loading instances…</p>
          ) : instances.length === 0 ? (
            <p className="text-xs text-muted-foreground/60">No running instances found. Launch an app first.</p>
          ) : (
            <div className="space-y-2">
              <label className="text-[11px] font-medium text-muted-foreground block">Select host instance</label>
              {instances.map(inst => (
                <button
                  key={inst.session_id}
                  type="button"
                  onClick={() => setColoc({ hostSessionId: inst.session_id })}
                  className={`w-full text-left p-2.5 rounded-lg border transition-all ${
                    value.coloc?.hostSessionId === inst.session_id
                      ? 'border-primary bg-primary/10'
                      : 'border-border/40 hover:border-border hover:bg-muted/20'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <div>
                      <span className="text-xs font-medium">{inst.app_name}</span>
                      <span className="text-[10px] text-muted-foreground ml-2">
                        {Math.round(inst.memory_mb / 1024)} GB / {inst.cpu_units / 1024} vCPU
                      </span>
                    </div>
                    <div className="flex gap-1">
                      {inst.coloc_apps.length > 0 && (
                        <Badge variant="secondary" className="text-[9px] h-4">
                          +{inst.coloc_apps.length} apps
                        </Badge>
                      )}
                      <Badge variant="outline" className="text-[9px] h-4 font-mono">
                        :{inst.used_ports[0]}
                      </Badge>
                    </div>
                  </div>
                  {inst.coloc_apps.length > 0 && (
                    <p className="text-[10px] text-muted-foreground/60 mt-1">
                      Running: {inst.coloc_apps.map(a => a.software_slug).join(', ')}
                    </p>
                  )}
                  <p className="text-[10px] text-muted-foreground/50 mt-0.5">
                    Used ports: {inst.used_ports.join(', ')}
                  </p>
                </button>
              ))}
            </div>
          )}

          {value.coloc?.hostSessionId && (
            <div>
              <label className="text-[11px] font-medium text-muted-foreground block mb-1.5">
                Port override (optional)
              </label>
              <Input
                type="number"
                min={1024}
                max={65535}
                placeholder="Leave blank to use app default"
                className="h-8 text-xs font-mono"
                value={value.coloc?.overridePort || ''}
                onChange={e => setColoc({ overridePort: e.target.value ? parseInt(e.target.value) : undefined })}
              />
              <p className="text-[10px] text-muted-foreground/60 mt-1">
                Required if the default port conflicts with the host app.
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
