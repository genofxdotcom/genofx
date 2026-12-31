/**
 * UsageDashboard — Shows meter consumption in Settings or as a standalone widget
 * Fetches from /api/build/usage (which returns all 3 meters + breakdown)
 */
import { useState, useEffect } from 'react';
import { useAuthFetch } from '@/hooks/useAuthFetch';

interface Meter {
  used: number;
  limit: number;
  unit: string;
}

export function UsageDashboard() {
  const authFetch = useAuthFetch();
  const [meters, setMeters] = useState<Record<string, Meter> | null>(null);
  const [plan, setPlan] = useState('free');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    authFetch('/api/billing/meters')
      .then(r => r.ok ? r.json() : null)
      .then(d => {
        if (d) {
          setMeters(d.meters);
          setPlan(d.plan || 'free');
        }
      })
      .finally(() => setLoading(false));
  }, [authFetch]);

  if (loading) return <div className="animate-pulse h-32 rounded-lg bg-muted/30" />;
  if (!meters) return null;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-medium">Usage This Month</h3>
        <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-accent/10 text-foreground/80 capitalize">{plan}</span>
      </div>

      <div className="space-y-3">
        <MeterBar label="Compute" meter={meters.compute} color="#3b82f6" />
        <MeterBar label="Build Minutes" meter={meters.build_minutes} color="#8b5cf6" />
        <MeterBar label="Storage" meter={meters.storage} color="#10b981" />
      </div>
    </div>
  );
}

function MeterBar({ label, meter, color }: { label: string; meter: Meter; color: string }) {
  const percent = meter.limit > 0 ? Math.min(100, (meter.used / meter.limit) * 100) : 0;
  const isHigh = percent >= 80;

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-xs">
        <span className="text-muted-foreground">{label}</span>
        <span className="font-mono text-muted-foreground">
          {formatNumber(meter.used)} / {formatNumber(meter.limit)} {meter.unit}
        </span>
      </div>
      <div className="h-2 rounded-full bg-muted/50 overflow-hidden">
        <div
          className="h-full rounded-full transition-all duration-500"
          style={{ width: `${percent}%`, backgroundColor: isHigh ? '#ef4444' : color }}
        />
      </div>
    </div>
  );
}

function formatNumber(n: number): string {
  if (n >= 1000000) return `${(n / 1000000).toFixed(1)}M`;
  if (n >= 1000) return `${(n / 1000).toFixed(1)}K`;
  return String(Math.round(n * 100) / 100);
}
