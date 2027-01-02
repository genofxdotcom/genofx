/**
 * EventsAnalytics — reads the custom D1 analytics API (no 31-day cap).
 * Range picker + stream filter + time-series chart + totals + CSV export.
 * Chart uses recharts (already a dependency).
 */
import { HugeiconsIcon } from '@hugeicons/react';
import { Download01Icon as Download } from '@hugeicons/core-free-icons';
import { useState, useEffect, useMemo } from 'react';
import {
  AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
} from 'recharts';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Button } from '@/components/ui/button';

const WORKER = 'https://genofx-healthcheck.genofx.workers.dev';

// Analytics events are stored keyed by JWT `sub` (= cognito_username), which the
// backend request logger writes as events.user_id. genofx:user.sub holds that same
// value; .id is the numeric RDS row id and will NOT match. Prefer sub, fall back to id.
function analyticsUserKey(): string | null {
  try {
    const u = localStorage.getItem('genofx:user');
    if (u) { const p = JSON.parse(u); return p.sub || p.cognito_username || p.id || null; }
  } catch {}
  return null;
}
const STREAMS = ['request', 'invocation', 'ai', 'email', 'deploy', 'billing', 'error'];
const RANGES: Record<string, number> = { '7d': 7, '30d': 30, '90d': 90, '1y': 365, 'all': 3650 };

export function EventsAnalytics() {
  const [stream, setStream] = useState('request');
  const [range, setRange] = useState('30d');
  const [series, setSeries] = useState<any[]>([]);
  const [totals, setTotals] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);

  const from = useMemo(() => Math.floor(Date.now() / 1000) - RANGES[range] * 86400, [range]);
  const gran = range === '7d' ? 'hour' : 'day';
  // Scope to the signed-in user — this panel lives on the user dashboard, not the CMS.
  const userId = useMemo(() => analyticsUserKey(), []);
  const qs = useMemo(
    () => `stream=${stream}&from=${from}&granularity=${gran}${userId ? `&user_id=${encodeURIComponent(userId)}` : ''}`,
    [stream, from, gran, userId],
  );

  useEffect(() => {
    setLoading(true);
    fetch(`${WORKER}/analytics/query?${qs}`)
      .then(r => r.ok ? r.json() : { series: [], totals: [] })
      .then(d => { setSeries(d.series || []); setTotals((d.totals || [])[0] || null); })
      .catch(() => { setSeries([]); setTotals(null); })
      .finally(() => setLoading(false));
  }, [qs]);

  const chartData = series.map((s: any) => ({ bucket: s.bucket, count: s.count, errors: s.errors }));

  return (
    <div className="rounded-xl border border-border/30 bg-card/20 p-4 space-y-4">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <h3 className="text-sm font-semibold">Your Analytics</h3>
        <div className="flex items-center gap-2">
          <Select value={stream} onValueChange={setStream}>
            <SelectTrigger className="h-8 w-32 text-xs"><SelectValue /></SelectTrigger>
            <SelectContent>
              {STREAMS.map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={range} onValueChange={setRange}>
            <SelectTrigger className="h-8 w-24 text-xs"><SelectValue /></SelectTrigger>
            <SelectContent>
              {Object.keys(RANGES).map(r => <SelectItem key={r} value={r}>{r === 'all' ? 'All time' : r}</SelectItem>)}
            </SelectContent>
          </Select>
          <Button
            variant="outline" size="sm" className="h-8 gap-1.5 text-xs"
            onClick={() => window.open(`${WORKER}/analytics/query?${qs}&format=csv`, '_blank')}
          >
            <HugeiconsIcon icon={Download} className="h-3.5 w-3.5"  /> Export
          </Button>
        </div>
      </div>

      {/* Totals */}
      <div className="grid grid-cols-3 gap-3">
        <Stat label="Events" value={totals?.count ?? 0} />
        <Stat label="Errors" value={totals?.errors ?? 0} accent={totals?.errors > 0 ? 'text-red-500' : undefined} />
        <Stat label={stream === 'ai' ? 'Tokens' : stream === 'request' || stream === 'invocation' ? 'Avg ms' : 'Sum'}
              value={metricValue(stream, totals)} />
      </div>

      {/* Time series */}
      <div className="h-56">
        {loading ? (
          <div className="h-full flex items-center justify-center text-xs text-muted-foreground">Loading…</div>
        ) : chartData.length === 0 ? (
          <div className="h-full flex items-center justify-center text-xs text-muted-foreground">No events in this range.</div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={chartData}>
              <defs>
                <linearGradient id="ev" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="hsl(var(--foreground))" stopOpacity={0.3} />
                  <stop offset="95%" stopColor="hsl(var(--foreground))" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" opacity={0.2} />
              <XAxis dataKey="bucket" tick={{ fontSize: 10 }} stroke="hsl(var(--muted-foreground))" />
              <YAxis tick={{ fontSize: 10 }} stroke="hsl(var(--muted-foreground))" allowDecimals={false} />
              <Tooltip contentStyle={{ background: 'hsl(var(--card))', border: '1px solid hsl(var(--border))', borderRadius: 8, fontSize: 12 }} />
              <Area type="monotone" dataKey="count" stroke="hsl(var(--foreground))" fill="url(#ev)" strokeWidth={2} />
            </AreaChart>
          </ResponsiveContainer>
        )}
      </div>
    </div>
  );
}

function metricValue(stream: string, t: any): string {
  if (!t) return '0';
  if (stream === 'ai') return String(Math.round(t.n2 || 0));
  if ((stream === 'request' || stream === 'invocation') && t.count) return `${Math.round((t.n1 || 0) / t.count)}`;
  return String(Math.round(t.n1 || 0));
}

function Stat({ label, value, accent }: { label: string; value: number | string; accent?: string }) {
  return (
    <div className="rounded-lg border border-border/20 bg-card/20 p-3">
      <p className="text-[10px] text-muted-foreground uppercase ">{label}</p>
      <p className={`text-xl font-semibold ${accent || ''}`}>{typeof value === 'number' ? value.toLocaleString() : value}</p>
    </div>
  );
}
