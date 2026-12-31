import { DEDICATED_PLANS, money, moneyHour, perHourUsd, perMonthUsd } from '@/lib/hostingPricing';
import { featureOn } from '@/lib/posthog';

/**
 * Shared (pay per 256 MB block, the MemoryPicker sizes) or Dedicated (a whole node for the app).
 * value: 'shared' or a dedicated plan id.
 */
export function PlanPicker({ value, onChange }: { value: string; onChange: (plan: string) => void }) {
  const isDedicated = value.startsWith('dedicated-');
  // PostHog flag 'dedicated_plans' (100% on). Turn it off in PostHog to hide dedicated plans without a deploy.
  const dedicatedOn = featureOn('dedicated_plans', true);
  const tile = (active: boolean) =>
    `rounded-xl p-3 text-left ring-1 transition-colors ${active ? 'ring-accent/60 bg-accent/10' : 'ring-border/60 bg-card hover:bg-muted/40'}`;
  return (
    <div className="grid gap-2">
      <label className="text-xs text-muted-foreground">Plan</label>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={() => onChange('shared')} className={tile(!isDedicated)}>
          <div className="text-sm font-medium">Shared</div>
          <div className="text-xs text-muted-foreground">Pay per 256 MB, by the hour. Shares its server with other apps.</div>
        </button>
        {dedicatedOn && <button type="button" onClick={() => onChange(DEDICATED_PLANS[0].id)} className={tile(isDedicated)}>
          <div className="text-sm font-medium">Dedicated</div>
          <div className="text-xs text-muted-foreground">A whole server for this app. Fixed monthly price.</div>
        </button>}
      </div>
      {isDedicated && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {DEDICATED_PLANS.map((p) => (
            <button key={p.id} type="button" onClick={() => onChange(p.id)} className={tile(value === p.id)}>
              <div className="text-sm font-medium">{p.label}</div>
              <div className="text-xs text-muted-foreground">{money(p.price_month_usd)}/month</div>
              <div className="text-[10px] text-muted-foreground/80">{moneyHour(perHourUsd(p.ram_mb))}/hour</div>
            </button>
          ))}
        </div>
      )}
      {!isDedicated && <p className="text-[10px] text-muted-foreground/60">Shared apps are billed {money(perMonthUsd(256))}/month per 256 MB block while they run.</p>}
    </div>
  );
}
