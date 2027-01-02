/**
 * Analytics Page — Account-wide usage metrics
 *
 * Sections:
 * 1. Quick stats (Functions, Pages, Storage)
 * 2. Credit Usage Area Chart (7 days)
 * 3. Storage Pie + Service Breakdown Bar (side by side)
 */
import { HugeiconsIcon } from '@hugeicons/react';
import { Activity01Icon as Activity, Alert01Icon as AlertTriangle, BracketsIcon as Braces, ElectricHomeIcon as Zap, GlobalIcon as Globe, HardDriveIcon as HardDrive, Mail01Icon as Mail, PenTool01Icon as PenTool } from '@hugeicons/core-free-icons';
import { useState, useEffect, useMemo } from 'react';
import { useAuthFetch } from '@/hooks/useAuthFetch';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import {
  AreaChart, Area, BarChart, Bar, PieChart, Pie, Cell,
  XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
} from 'recharts';
import { StatCard } from "@/components/StatCard";
import { Skeleton } from '@/components/ui/skeleton';
import { EventsAnalytics } from '@/components/analytics/EventsAnalytics';
import WelcomeWizard from '@/components/onboarding/WelcomeWizard';

function generateEmptyChart(days: number) {
  const data = [];
  const now = new Date();
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(now);
    d.setDate(d.getDate() - i);
    data.push({ date: d.toLocaleDateString('en', { weekday: 'short' }), value: 0 });
  }
  return data;
}

const STORAGE_COLORS = ['hsl(var(--foreground))', 'hsl(var(--muted-foreground))'];

export default function Dashboard() {
  useDocumentTitle("Analytics");
  const authFetch = useAuthFetch();

  const [stats, setStats] = useState({
    functions_count: 0,
    functions_invocations: 0,
    functions_errors: 0,
    pages_count: 0,
    storage_used_gb: 0,
    storage_limit_gb: 0.5,
    plan: 'free',
  });
  const [computeChart, setComputeChart] = useState(() => generateEmptyChart(7));
  const [loading, setLoading] = useState(true);
  const [showWelcome, setShowWelcome] = useState(false);
  const [storageWarning, setStorageWarning] = useState<{ allowed: boolean; message?: string; days_remaining?: number } | null>(null);

  useEffect(() => {
    const load = async () => {
      let newStats: any = { ...stats };
      try {
        const [functionsRes, pagesRes, storageRes, chartRes, storageStatusRes] = await Promise.all([
          authFetch('/api/functions').catch(() => null),
          authFetch('/api/pages/sites').catch(() => null),
          authFetch('/api/drive/usage').catch(() => null),
          authFetch('/api/dashboard/usage-chart').catch(() => null),
          authFetch('/api/storage/status').catch(() => null),
        ]);


        if (functionsRes?.ok) {
          const d = await functionsRes.json();
          const fns = d.functions || [];
          newStats.functions_count = fns.length;
          newStats.functions_invocations = fns.reduce((s: number, f: any) => s + Number(f.invocations || 0), 0);
          newStats.functions_errors = fns.reduce((s: number, f: any) => s + (f.errors || 0), 0);
        }

        if (pagesRes?.ok) {
          const d = await pagesRes.json();
          newStats.pages_count = (d.sites || []).length;
        }


        if (storageRes?.ok) {
          const d = await storageRes.json();
          newStats.storage_used_gb = d.usedBytes ? d.usedBytes / (1024 * 1024 * 1024) : 0;
          // No hard limit — storage is pay-per-use, show relative to 1GB baseline
          newStats.storage_limit_gb = Math.max(1, Math.ceil(newStats.storage_used_gb + 0.5));
        }

        if (chartRes?.ok) {
          const d = await chartRes.json();
          if (d.chart && d.chart.length > 0) setComputeChart(d.chart);
        }

        if (storageStatusRes?.ok) {
          const d = await storageStatusRes.json();
          if (!d.allowed) setStorageWarning(d);
        }

        setStats(newStats);
      } catch {}
      setLoading(false);
      if (newStats.functions_count === 0 && newStats.pages_count === 0 && !localStorage.getItem('onboarding:completed')) {
        setShowWelcome(true);
      }
    };
    load();
  }, [authFetch]);

  const storagePieData = useMemo(() => [
    { name: 'Used', value: Math.round(stats.storage_used_gb * 100) / 100 || 0.01 },
    { name: 'Available', value: Math.round((stats.storage_limit_gb - stats.storage_used_gb) * 100) / 100 },
  ], [stats.storage_used_gb, stats.storage_limit_gb]);

  const serviceBarData = useMemo(() => [
    { name: 'Functions', value: stats.functions_invocations },
    { name: 'Pages', value: stats.pages_count },
  ], [stats]);

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6 pb-20">
      {showWelcome && (
        <WelcomeWizard
          open={showWelcome}
          onClose={() => setShowWelcome(false)}
        />
      )}

      {/* Header */}
      <div>
        <h1 className="text-2xl font-semibold ">Analytics</h1>
        <p className="text-sm text-muted-foreground mt-0.5">Account-wide usage across all services.</p>
      </div>

      {/* Custom event analytics (D1-backed, any range, exportable) */}
      <EventsAnalytics />

      {/* Storage Warning Banner */}
      {storageWarning && !storageWarning.allowed && (
        <div className="rounded-xl bg-orange-500/10 border border-orange-500/30 p-4 flex items-start gap-3">
          <HugeiconsIcon icon={AlertTriangle} className="h-5 w-5 text-orange-500 flex-shrink-0 mt-0.5"  />
          <div>
            <p className="text-sm font-medium text-orange-400">Storage Payment Required</p>
            <p className="text-xs text-muted-foreground mt-1">{storageWarning.message}</p>
            {storageWarning.days_remaining !== undefined && (
              <p className="text-xs text-orange-400/80 mt-1">{storageWarning.days_remaining} days remaining before auto-cleanup.</p>
            )}
          </div>
        </div>
      )}

      {/* Stats Cards */}
      {loading ? (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          {[1,2,3,4,5].map(i => <Skeleton key={i} className="h-24 rounded-2xl" />)}
        </div>
      ) : (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          <StatCard icon={Braces} label="Functions" value={stats.functions_count} sub={`${stats.functions_invocations.toLocaleString()} invocations, all time`} />
          <StatCard icon={Globe} label="Pages" value={stats.pages_count} sub="sites deployed" />
          <StatCard icon={HardDrive} label="Storage" value={`${stats.storage_used_gb.toFixed(2)} GB`} sub="used" />
        </div>
      )}

      {/* Credit Usage Chart */}
      {loading ? <Skeleton className="h-[260px] rounded-2xl" /> : (
        <div className="rounded-2xl bg-muted/20 p-5">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <HugeiconsIcon icon={Activity} className="h-4 w-4 text-blue-400"  />
              <h3 className="text-sm font-semibold">Credit Usage (7 days)</h3>
            </div>
            <span className="text-xs text-muted-foreground capitalize">{stats.plan} plan</span>
          </div>
          <ResponsiveContainer width="100%" height={200}>
            <AreaChart data={computeChart}>
              <defs>
                <linearGradient id="areaGradient" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="hsl(var(--foreground))" stopOpacity={0.3} />
                  <stop offset="95%" stopColor="hsl(var(--foreground))" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" opacity={0.3} />
              <XAxis dataKey="date" tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }} axisLine={false} tickLine={false} unit="$" />
              <Tooltip contentStyle={{ backgroundColor: 'hsl(var(--card))', border: '1px solid hsl(var(--border))', borderRadius: '12px', fontSize: '12px' }} formatter={(v: number) => [`$${v.toFixed(2)}`, 'Credits Used']} />
              <Area type="monotone" dataKey="value" stroke="hsl(var(--foreground))" fill="url(#areaGradient)" strokeWidth={2} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}

      {/* Storage + Service Usage side by side */}
      {loading ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <Skeleton className="h-[260px] rounded-2xl" />
          <Skeleton className="h-[260px] rounded-2xl" />
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Storage Donut */}
          <div className="rounded-2xl bg-muted/20 p-5">
            <div className="flex items-center gap-2 mb-4">
              <HugeiconsIcon icon={HardDrive} className="h-4 w-4 text-sky-400"  />
              <h3 className="text-sm font-semibold">Storage</h3>
            </div>
            <div className="flex items-center justify-center">
              <ResponsiveContainer width={180} height={180}>
                <PieChart>
                  <Pie data={storagePieData} cx="50%" cy="50%" innerRadius={55} outerRadius={80} dataKey="value" paddingAngle={2}>
                    {storagePieData.map((_, idx) => (
                      <Cell key={idx} fill={STORAGE_COLORS[idx]} opacity={idx === 0 ? 1 : 0.3} />
                    ))}
                  </Pie>
                  <Tooltip contentStyle={{ backgroundColor: 'hsl(var(--card))', border: '1px solid hsl(var(--border))', borderRadius: '12px', fontSize: '12px' }} formatter={(v: number) => [`${v.toFixed(3)} GB`]} />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div className="flex justify-center gap-4 mt-2">
              <div className="flex items-center gap-1.5">
                <div className="h-2.5 w-2.5 rounded-full bg-primary" />
                <span className="text-xs text-muted-foreground">Used ({stats.storage_used_gb.toFixed(2)} GB)</span>
              </div>
              <div className="flex items-center gap-1.5">
                <div className="h-2.5 w-2.5 rounded-full bg-muted" />
                <span className="text-xs text-muted-foreground">Available</span>
              </div>
            </div>
            <p className="text-center text-xs text-muted-foreground/60 mt-2">Charged at $0.08/GB per month</p>
          </div>

          {/* Service Breakdown Bar */}
          <div className="rounded-2xl bg-muted/20 p-5">
            <div className="flex items-center gap-2 mb-4">
              <HugeiconsIcon icon={Zap} className="h-4 w-4 text-amber-400"  />
              <h3 className="text-sm font-semibold">Service Activity</h3>
            </div>
            <ResponsiveContainer width="100%" height={180}>
              <BarChart data={serviceBarData}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" opacity={0.3} />
                <XAxis dataKey="name" tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={{ backgroundColor: 'hsl(var(--card))', border: '1px solid hsl(var(--border))', borderRadius: '12px', fontSize: '12px' }} />
                <Bar dataKey="value" fill="hsl(var(--foreground))" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
            <p className="text-center text-xs text-muted-foreground/60 mt-2">Total activity per service this period</p>
          </div>
        </div>
      )}
    </div>
  );
}

