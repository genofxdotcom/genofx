/**
 * LimitsPanel — Usage → Limits. The credit-only answer to "I paid but I'm still capped":
 * every gated resource (pages, functions, hosted apps) shows free/used/unlocked,
 * and a single "Unlock +1 (permanent)" button pays a ONE-TIME credit fee to raise the cap forever.
 * No subscription; pay once, keep the higher limit. Backed by /api/billing/item-limits + /unlock-item.
 */
import { HugeiconsIcon } from '@hugeicons/react';
import {
  File01Icon as FileIcon, FunctionIcon as Fn, Mail01Icon as Mail, ServerStack01Icon as Server,
  PlusSignIcon as Plus, Loading03Icon as Loader2, CheckmarkCircle02Icon as Check,
} from '@hugeicons/core-free-icons';
import { useCallback, useEffect, useState } from 'react';
import { useAuthFetch } from '@/hooks/useAuthFetch';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { Skeleton } from '@/components/ui/skeleton';
import { useDialogs } from '@/components/dialogs/DialogsProvider';
import { toast } from 'sonner';

type ItemType = 'pages' | 'functions' | 'hosting';
interface Limit { allowed: boolean; current: number; free: number; unlocked: number; total: number; remaining: number; price: number; canUnlock: boolean; }

const META: Record<ItemType, { label: string; icon: any; unit: string; help: string }> = {
  hosting:   { label: 'Hosted apps', icon: Server, unit: 'app',      help: 'Always-on apps & Docker deployments' },
  pages:     { label: 'Pages sites', icon: FileIcon, unit: 'site',   help: 'Static sites on the global CDN' },
  functions: { label: 'Functions',   icon: Fn, unit: 'function',     help: 'Serverless endpoints' },
};
const ORDER: ItemType[] = ['hosting', 'pages', 'functions'];

export function LimitsPanel() {
  const authFetch = useAuthFetch();
  const { confirm } = useDialogs();
  const [limits, setLimits] = useState<Record<string, Limit> | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try { const r = await authFetch('/api/billing/item-limits'); if (r.ok) setLimits((await r.json()).limits || {}); }
    catch { /* keep last */ }
    setLoading(false);
  }, [authFetch]);
  useEffect(() => { load(); }, [load]);

  const unlock = async (type: ItemType, l: Limit) => {
    const price = `$${(l.price / 100).toFixed(2)}`;
    if (!l.canUnlock) { toast.error(`Not enough credits — unlocking +1 ${META[type].unit} costs ${price}.`); return; }
    const ok = await confirm({
      title: `Unlock +1 ${META[type].label.toLowerCase()}?`,
      description: `This is a one-time ${price} charge from your credits. The higher limit is permanent — you won't be charged again for it.`,
      confirmText: `Unlock for ${price}`,
    });
    if (!ok) return;
    setBusy(type);
    try {
      const r = await authFetch('/api/billing/unlock-item', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ item_type: type, count: 1 }) });
      const d = await r.json();
      if (r.ok) { toast.success(`Unlocked +1 ${META[type].unit} for ${price}`); await load(); }
      else toast.error(d.error || 'Unlock failed');
    } catch { toast.error('Unlock failed'); }
    setBusy(null);
  };

  if (loading) return <Skeleton className="h-56 w-full rounded-xl" />;

  return (
    <div className="rounded-xl ring-1 ring-border/60 bg-card/20 p-5">
      <div className="grid gap-1 mb-4">
        <h3 className="text-sm font-semibold text-foreground">Resource limits</h3>
        <p className="text-sm text-muted-foreground">Every account gets a free amount of each resource. Need more? Unlock extra slots permanently with a one-time credit payment — no subscription.</p>
      </div>
      <div className="divide-y divide-border/50">
        {ORDER.filter(t => limits?.[t]).map((t) => {
          const l = limits![t]; const m = META[t];
          const pct = l.total > 0 ? Math.min(100, Math.round((l.current / l.total) * 100)) : 0;
          const atLimit = l.total > 0 && l.current >= l.total;
          return (
            <div key={t} className="flex items-center gap-4 py-3.5">
              <span className="h-9 w-9 rounded-lg bg-muted/40 ring-1 ring-border/50 flex items-center justify-center shrink-0">
                <HugeiconsIcon icon={m.icon} className="h-4 w-4 text-foreground/80" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-medium text-foreground">{m.label}</span>
                  {l.unlocked > 0 && <span className="text-[10px] text-emerald-500 inline-flex items-center gap-0.5"><HugeiconsIcon icon={Check} className="h-3 w-3" />+{l.unlocked} unlocked</span>}
                </div>
                <p className="text-xs text-muted-foreground">{m.help}</p>
                <div className="mt-1.5 flex items-center gap-2">
                  <Progress value={pct} className={`h-1.5 w-40 ${pct >= 100 ? '[&>div]:bg-cosmic' : pct >= 80 ? '[&>div]:bg-yellow-500' : ''}`} />
                  <span className="text-xs tabular-nums text-muted-foreground">{l.current}/{l.total} used</span>
                </div>
              </div>
              <div className="shrink-0 text-right">
                <Button size="sm" variant={atLimit ? 'default' : 'outline'} className="gap-1.5" disabled={busy === t || !l.canUnlock} onClick={() => unlock(t, l)}>
                  {busy === t ? <HugeiconsIcon icon={Loader2} className="h-3.5 w-3.5 animate-spin" /> : <HugeiconsIcon icon={Plus} className="h-3.5 w-3.5" />}
                  Unlock +1
                </Button>
                <p className="text-[11px] text-muted-foreground mt-1">${(l.price / 100).toFixed(2)} one-time{!l.canUnlock && <span className="text-cosmic"> · add credits</span>}</p>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default LimitsPanel;
