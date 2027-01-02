/**
 * UsageSettings — Credit System usage display (v16)
 *
 * Free:  per-service limits — AI 1 build/day and 3/month, 1 GB storage, 100 functions, 10 sites,
 *        10 email inboxes. Past a free allowance, credits pay (pay-as-you-go); with none, the action is blocked.
 * Paid:  same limits, expandable; usage metered from credit balance.
 */
import { HugeiconsIcon } from '@hugeicons/react';
import { BracketsIcon as Braces, CrownIcon as Crown, ElectricHomeIcon as Zap, HardDriveIcon as HardDrive, Mail01Icon as Mail, RefreshIcon as RefreshCw, Wrench01Icon as Wrench } from '@hugeicons/core-free-icons';
import { useEffect, useState } from "react";
import { useAuthFetch } from "@/hooks/useAuthFetch";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { LimitsPanel } from "@/components/settings/LimitsPanel";

// Plan limits (mirrors backend config/plans.js v13)
const PLAN_LIMITS = {
  free: {
    compute_monthly: 10000,
    storage_bytes: 1 * 1024 * 1024 * 1024,
    storage_label: '1 GB',
    email_daily: 5,
    max_functions: 100,
    max_sites: 10,
  },
  enterprise: {
    compute_monthly: Infinity,
    storage_bytes: Infinity,
    storage_label: 'metered',
    email_daily: Infinity,
    max_functions: Infinity,
    max_sites: Infinity,
  },
};

function fmtBytes(bytes: number): string {
  if (bytes === 0) return "0 B";
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${(bytes / 1024).toFixed(0)} KB`;
}

function fmtNumber(n: number): string {
  if (!isFinite(n)) return '∞';
  if (n >= 1000000) return `${(n / 1000000).toFixed(1)}M`;
  if (n >= 1000) return `${(n / 1000).toFixed(0)}K`;
  return n.toString();
}

function UsageMeter({ label, icon: Icon, used, limit, unit, overageNote, color }: {
  label: string; icon: any; used: number; limit: number; unit?: string; overageNote?: string; color?: string;
}) {
  const pct = limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0;
  const warn = pct >= 80;
  const crit = pct >= 100;

  return (
    <Card className="border-border/50">
      <CardHeader className="pb-2 pt-4 px-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <HugeiconsIcon icon={Icon} className={`h-4 w-4 ${color || 'text-muted-foreground'}`} />
            <CardTitle className="text-xs">{label}</CardTitle>
          </div>
          <Badge variant="outline" className={`text-[10px] h-4 px-1.5 ${
            crit ? "border-red-500 text-red-500" : warn ? "border-yellow-500 text-yellow-500" : "border-border"
          }`}>
            {pct}%
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="px-4 pb-4 space-y-2">
        <Progress
          value={pct}
          className={`h-2 ${crit ? "[&>div]:bg-red-500" : warn ? "[&>div]:bg-yellow-500" : ""}`}
        />
        <div className="flex justify-between text-xs text-muted-foreground">
          <span>{fmtNumber(used)} {unit || ''} used</span>
          <span>{fmtNumber(limit)} {unit || ''} limit</span>
        </div>
        {overageNote && (
          <p className="text-[10px] text-muted-foreground/70">{overageNote}</p>
        )}
      </CardContent>
    </Card>
  );
}

export function UsageSettings({ currentWorkspaceId }: { currentWorkspaceId: string }) {
  const authFetch = useAuthFetch();
  const [plan, setPlan] = useState<'free' | 'enterprise'>('free');
  const [storageUsed, setStorageUsed] = useState(0);
  // Monthly function requests come from the billing meter (the same figure billing charges on), not from the lifetime counters
  const [computeUsed, setComputeUsed] = useState(0);
  const [computeLimit, setComputeLimit] = useState<number | null>(null);
  const [emailUsed, setEmailUsed] = useState(0);
  const [functionsCount, setFunctionsCount] = useState(0);
  const [sitesCount, setSitesCount] = useState(0);
  const [builds, setBuilds] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const limits = PLAN_LIMITS[plan];

  const load = async () => {
    try {
      const [billingRes, storageRes, functionsRes, pagesRes, buildsRes, metersRes] = await Promise.all([
        authFetch('/api/billing/status').catch(() => null),
        authFetch('/api/drive/usage').catch(() => null),
        authFetch('/api/functions').catch(() => null),
        authFetch('/api/pages/sites').catch(() => null),
        authFetch('/api/usage/builds').catch(() => null),
        authFetch('/api/billing/meters').catch(() => null),
      ]);

      // the monthly function requests and their limit: the billing meter, the same figures billing uses
      if (metersRes?.ok) {
        const m = await metersRes.json();
        setComputeUsed(Number(m.meters?.compute?.used || 0));
        setComputeLimit(m.meters?.compute?.limit == null ? null : Number(m.meters.compute.limit));
      }

      if (buildsRes?.ok) setBuilds(await buildsRes.json());

      if (billingRes?.ok) {
        const d = await billingRes.json();
        setPlan(d.plan === 'enterprise' ? 'enterprise' : 'free');
      }

      if (storageRes?.ok) {
        const d = await storageRes.json();
        setStorageUsed(d.used ?? d.totalBytes ?? d.usedBytes ?? 0);
      }

      if (functionsRes?.ok) {
        const d = await functionsRes.json();
        const fns = d.functions || [];
        setFunctionsCount(fns.length);
      }

      if (pagesRes?.ok) {
        const d = await pagesRes.json();
        setSitesCount((d.sites || []).length);
      }
    } catch {}
    finally { setLoading(false); setRefreshing(false); }
  };

  useEffect(() => { load(); }, [currentWorkspaceId]);
  const handleRefresh = () => { setRefreshing(true); load(); };

  if (loading) {
    return (
      <div className="space-y-3">
        <Skeleton className="h-4 w-24 rounded" />
        <Skeleton className="h-28 rounded-xl" />
        <Skeleton className="h-28 rounded-xl" />
        <Skeleton className="h-28 rounded-xl" />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-sm font-semibold">Usage</h3>
          <p className="text-xs text-muted-foreground">Current billing period</p>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant={plan === 'enterprise' ? 'default' : 'secondary'} className="text-[10px]">
            {plan === 'enterprise' ? <><HugeiconsIcon icon={Crown} className="h-2.5 w-2.5 mr-1"  />Enterprise</> : 'Free'}
          </Badge>
          <Button variant="ghost" size="sm" className="h-6 w-6 p-0" onClick={handleRefresh} disabled={refreshing}>
            <HugeiconsIcon icon={RefreshCw} className={`h-3 w-3 ${refreshing ? "animate-spin" : ""}`}  />
          </Button>
        </div>
      </div>

      {/* Compute (Function Invocations) */}
      <UsageMeter
        label="Function Requests"
        icon={Zap}
        used={computeUsed}
        limit={computeLimit ?? limits.compute_monthly}
        unit="requests"
        overageNote="Past 100,000 requests: $0.60 per million, from credits. GB-seconds past 100,000: $50 per million."
        color="text-blue-500"
      />

      {/* Storage */}
      <UsageMeter
        label="Storage"
        icon={HardDrive}
        used={Number((storageUsed / (1024 * 1024 * 1024)).toFixed(2))}
        limit={limits.storage_bytes / (1024 * 1024 * 1024)}
        unit="GB"
        overageNote={plan === 'enterprise' ? '$0.08/GB/month (from credits)' : `Hard cap at ${limits.storage_label}`}
        color="text-sky-500"
      />


      {/* Builds: git builds for Pages and Functions. Free minutes first, then $0.01 a minute from credits. */}
      {builds && (
        <>
          <UsageMeter
            label="Build minutes"
            icon={Wrench}
            used={builds.monthMinutesUsed}
            limit={builds.freeMinutes ?? 0}
            unit="min"
            overageNote={`Past ${builds.freeMinutes} min: $0.005 a minute from credits`}
            color="text-amber-500"
          />
          <p className="px-1 text-xs text-muted-foreground">
            This month: {builds.billableMinutes} min past the free allowance, ${(builds.chargedCentsThisMonth / 100).toFixed(2)} from credits.
            A build stops at {builds.buildTimeLimitMinutes} minutes.
          </p>
        </>
      )}

      {/* Resource Counts */}
      <Card className="border-border/50">
        <CardHeader className="pb-2 pt-4 px-4">
          <div className="flex items-center gap-2">
            <HugeiconsIcon icon={Braces} className="h-4 w-4 text-muted-foreground"  />
            <CardTitle className="text-xs">Resources</CardTitle>
          </div>
        </CardHeader>
        <CardContent className="px-4 pb-4">
          <div className="grid grid-cols-2 gap-3 text-xs">
            <div>
              <span className="text-muted-foreground">Functions</span>
              <p className="font-medium">{functionsCount} / {limits.max_functions}</p>
            </div>
            <div>
              <span className="text-muted-foreground">Sites</span>
              <p className="font-medium">{sitesCount} / {limits.max_sites}</p>
            </div>
            <div>
              <span className="text-muted-foreground">Storage</span>
              <p className="font-medium">{limits.storage_label}</p>
            </div>
            <div>
              <span className="text-muted-foreground">Plan</span>
              <p className="font-medium capitalize">{plan}</p>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Resource limits — raise any cap permanently with a one-time credit payment */}
      <LimitsPanel />

      {/* Load credits CTA (free only) */}
      {plan === 'free' && (
        <Card className="border-primary/30 bg-primary/5">
          <CardContent className="px-4 py-4 flex items-center justify-between">
            <div>
              <p className="text-xs font-medium">Need more? Load credits</p>
              <p className="text-[10px] text-muted-foreground">No subscription — pay only for usage. Balance never expires.</p>
            </div>
            <Button size="sm" className="h-7 text-xs gap-1" onClick={() => window.location.href = "/settings?tab=billing"}>
              <HugeiconsIcon icon={Crown} className="h-3 w-3"  /> Add Credits
            </Button>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
