/**
 * Cost Management — Full usage tracking, limits, overages, and cost projections.
 *
 * Shows every metered service with:
 * - Current usage vs limit
 * - Cost per service (monthly or usage-based)
 * - Overage tracking with red badges
 * - Free plan vs Enterprise plan comparison
 *
 * When adding a new metered service:
 *   1. Backend: add to SERVICE_REGISTRY in costManagementService.js
 *   2. Frontend: add entry to serviceOrder below
 */

import { HugeiconsIcon } from '@hugeicons/react';
import {
  BracketsIcon as Braces,
  CrownIcon as Crown,
  ElectricHomeIcon as Zap,
  HardDriveIcon as HardDrive,
  Mail01Icon as Mail,
  RefreshIcon as RefreshCw,
  Rocket01Icon as Rocket,
  ServerStack01Icon as Server,
  Wrench01Icon as Wrench,
} from '@hugeicons/core-free-icons';
import { useEffect, useState } from "react";
import { useAuthFetch } from "@/hooks/useAuthFetch";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

interface ServiceCost {
  key: string;
  label: string;
  used: number;
  limit: number;
  unit: string;
  cost: number;
  overage: number;
  period: string;
  notes?: string;
}

interface CostBreakdown {
  plan: 'free' | 'enterprise';
  services: ServiceCost[];
  total_monthly_cost: number;
}

const ICONS: Record<string, any> = {
  hosting_app: Rocket,
  hosting_ram: Server,
  compute: Zap,
  storage: HardDrive,
  ai_builder: Wrench,
  pages: Braces,
  functions: Braces,
};

const COLORS: Record<string, string> = {
  hosting_app: 'text-blue-500',
  hosting_ram: 'text-indigo-500',
  compute: 'text-sky-500',
  storage: 'text-sky-500',
  ai_builder: 'text-amber-500',
  pages: 'text-rose-500',
  functions: 'text-violet-500',
};

export function CostManagement() {
  const authFetch = useAuthFetch();
  const [data, setData] = useState<CostBreakdown | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = async () => {
    setRefreshing(true);
    try {
      const res = await authFetch('/api/cost/breakdown');
      if (res.ok) {
        const d = await res.json();
        setData(d);
      }
    } catch {}
    setLoading(false);
    setRefreshing(false);
  };

  useEffect(() => { load(); }, []);

  if (loading) {
    return (
      <div className="space-y-3">
        <div className="h-20 rounded-xl bg-muted/40 animate-pulse" />
        <div className="h-20 rounded-xl bg-muted/40 animate-pulse" />
        <div className="h-20 rounded-xl bg-muted/40 animate-pulse" />
      </div>
    );
  }

  const plan = data?.plan || 'free';
  const services = data?.services || [];
  const totalCost = data?.total_monthly_cost || 0;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold">Cost Management</h2>
          <p className="text-xs text-muted-foreground">
            Plan: <Badge variant="outline" className="text-[10px] h-4">{plan === 'enterprise' ? 'Enterprise' : 'Free'}</Badge>
            {' '}{plan === 'free' && '· Upgrade for unlimited usage'}
          </p>
        </div>
        <button onClick={load} className="text-xs text-muted-foreground hover:text-foreground flex items-center gap-1">
          <HugeiconsIcon icon={RefreshCw} className={`h-3 w-3 ${refreshing ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {/* Cost Summary Card */}
      <Card className="border-border/50">
        <CardContent className="p-4">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs text-muted-foreground">Estimated monthly cost</p>
              <p className="text-2xl font-semibold">${totalCost.toFixed(2)}</p>
            </div>
            {plan === 'free' && totalCost > 0 && (
              <Badge className="bg-red-500/10 text-red-500 border-red-500/20 text-[10px]">
                Would cost ${totalCost.toFixed(2)} on paid
              </Badge>
            )}
            {plan === 'enterprise' && (
              <div className="text-right">
                <p className="text-[10px] text-muted-foreground">Deducted from credit balance</p>
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Service List */}
      <div className="space-y-3">
        {services.map((svc) => {
          const icon = ICONS[svc.key] || Wrench;
          const color = COLORS[svc.key] || 'text-muted-foreground';
          const hasLimit = svc.limit !== Infinity && svc.limit !== 0;
          const pct = hasLimit ? Math.min(100, Math.round((svc.used / svc.limit) * 100)) : 0;
          const warn = pct >= 80;
          const crit = svc.overage > 0;

          return (
            <Card
              key={svc.key}
              className={cn(
                "border-border/50 transition-all",
                crit && "border-red-500/30 bg-red-500/[0.02]"
              )}
            >
              <CardHeader className="pb-2 pt-4 px-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <HugeiconsIcon icon={icon} className={cn("h-4 w-4", color)} />
                    <CardTitle className="text-xs">{svc.label}</CardTitle>
                    {svc.notes && (
                      <span className="text-[10px] text-muted-foreground hidden sm:inline">({svc.notes})</span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    {crit && svc.cost > 0 && (
                      <Badge className="bg-red-500/10 text-red-500 border-red-500/20 text-[10px] h-4">
                        +${svc.cost.toFixed(2)}
                      </Badge>
                    )}
                    <Badge variant="outline" className={cn("text-[10px] h-4",
                      crit ? "border-red-500 text-red-500" : warn ? "border-yellow-500 text-yellow-500" : "border-border"
                    )}>
                      {svc.limit === -1 ? 'Unlimited' : hasLimit ? `${pct}%` : 'Unlimited'}
                    </Badge>
                  </div>
                </div>
              </CardHeader>

              <CardContent className="px-4 pb-4 space-y-2">
                {hasLimit && svc.limit !== -1 && (
                  <Progress
                    value={pct}
                    className={cn("h-2",
                      crit ? "[&>div]:bg-red-500" : warn ? "[&>div]:bg-yellow-500" : ""
                    )}
                  />
                )}
                <div className="flex justify-between text-xs text-muted-foreground">
                  <span>
                    {svc.used.toLocaleString()} {svc.unit} used
                    {crit && plan === 'free' && (
                      <span className="text-red-500 ml-1">· Over limit</span>
                    )}
                  </span>
                  <span>
                    {svc.limit === -1 ? 'Unlimited' : hasLimit ? `${svc.limit.toLocaleString()} max` : 'Unlimited'}
                    {svc.period && (
                      <span className="text-[10px] ml-1 opacity-60">/ {svc.period}</span>
                    )}
                  </span>
                </div>
                {svc.overage > 0 && plan === 'enterprise' && (
                  <p className="text-[10px] text-muted-foreground/70">
                    Overage: {svc.overage.toLocaleString()} {svc.unit} × ${(() => {
                      switch (svc.key) {
                        case 'compute': return '0.50/M requests';
                        case 'storage': return '0.08/GB';
                        case 'ai_builder': return '0.008/step';
                        default: return 'metered';
                      }
                    })()}
                  </p>
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Limitations Note */}
      <div className="text-[10px] text-muted-foreground/50 px-1">
        * Free limits reset at midnight UTC. Costs shown are estimates based on current usage.
        Actual billing may vary. Enterprise users are charged per-usage from their credit balance.
      </div>
    </div>
  );
}
