/**
 * ItemLimitBar — Reusable limit display + unlock button for item-gated services.
 *
 * Shows: used / (free + unlocked) with visual bar and unlock button.
 * Credit-only system: no subscriptions. Users unlock with credit balance.
 */

import { HugeiconsIcon } from '@hugeicons/react';
import { LockKeyIcon as Lock, PlusSignIcon as Plus } from '@hugeicons/core-free-icons';
import { useEffect, useState } from "react";
import { useAuthFetch } from "@/hooks/useAuthFetch";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";

interface LimitInfo {
  allowed: boolean;
  current: number;
  free: number;
  unlocked: number;
  total: number;
  remaining: number;
  price: number;
  canUnlock: boolean;
}

interface Props {
  itemType: 'pages' | 'functions' | 'ai_projects';
  label: string;
  onLimitChange?: () => void;
  /** Bump this value (e.g. after a create/delete) to force the bar to re-fetch. */
  refreshKey?: number | string;
}

export function ItemLimitBar({ itemType, label, onLimitChange, refreshKey }: Props) {
  const authFetch = useAuthFetch();
  const [limit, setLimit] = useState<LimitInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [unlocking, setUnlocking] = useState(false);

  const load = async () => {
    try {
      const r = await authFetch('/api/billing/item-limits');
      if (r.ok) {
        const d = await r.json();
        setLimit(d.limits[itemType] || null);
      }
    } catch {}
    setLoading(false);
  };

  // Re-fetch on mount, on itemType change, and whenever refreshKey changes
  // (parents bump it after a create or delete so current/total stay accurate).
  useEffect(() => { load(); }, [itemType, refreshKey]);

  const handleUnlock = async () => {
    if (!limit?.canUnlock) { toast.error('Insufficient credits to unlock'); return; }
    setUnlocking(true);
    try {
      const r = await authFetch('/api/billing/unlock-item', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ item_type: itemType, count: 1 }),
      });
      if (r.ok) {
        const d = await r.json();
        toast.success(`Unlocked +1 ${label} for $${(d.totalCostCents / 100).toFixed(2)}`);
        await load();
        onLimitChange?.();
      } else {
        const e = await r.json();
        toast.error(e.error || 'Unlock failed');
      }
    } catch {}
    setUnlocking(false);
  };

  if (loading || !limit) {
    return (
      <div className="h-8 rounded-lg bg-muted/40 animate-pulse" />
    );
  }

  const pct = limit.total > 0 ? Math.min(100, Math.round((limit.current / limit.total) * 100)) : 0;
  const atLimit = !limit.allowed;
  const unlimited = limit.total < 0;

  return (
    <div className="rounded-lg border border-border/40 bg-card/30 p-3 space-y-2">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="text-xs font-medium">{label}</span>
          <Badge variant="outline" className="text-[10px] h-4 px-1.5">
            {unlimited ? `∞` : `${limit.current}/${limit.total}`}
          </Badge>
          {limit.unlocked > 0 && (
            <Badge variant="secondary" className="text-[10px] h-4 px-1.5">+{limit.unlocked} unlocked</Badge>
          )}
        </div>
        {!unlimited && atLimit && (
          <Badge variant="destructive" className="text-[10px] h-4 gap-1">
            <HugeiconsIcon icon={Lock} className="h-2.5 w-2.5" /> Limit reached
          </Badge>
        )}
      </div>

      {!unlimited && (
        <Progress value={pct} className={`h-1.5 ${pct >= 100 ? '[&>div]:bg-red-500' : pct >= 80 ? '[&>div]:bg-yellow-500' : ''}`} />
      )}

      {!unlimited && atLimit && limit.canUnlock && (
        <Button size="sm" variant="outline" className="h-7 text-[11px] w-full" onClick={handleUnlock} disabled={unlocking}>
          <HugeiconsIcon icon={Plus} className="h-3 w-3 mr-1" />
          {unlocking ? 'Unlocking...' : `Unlock +1 for $${(limit.price / 100).toFixed(2)}`}
        </Button>
      )}

      {!unlimited && atLimit && !limit.canUnlock && (
        <p className="text-[11px] text-red-400 text-center">Add credits to unlock more {label.toLowerCase()}.</p>
      )}
    </div>
  );
}
