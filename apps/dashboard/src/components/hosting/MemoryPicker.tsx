import { HugeiconsIcon } from '@hugeicons/react';
import { InformationCircleIcon as Info } from '@hugeicons/core-free-icons';
import { RAM_OPTIONS_MB, perHourUsd, perMonthUsd, moneyHour, money, ramLabel } from '@/lib/hostingPricing';

/** Memory size with its price. Billed per hour while the app runs; a sleeping app is not charged. */
export function MemoryPicker({ value, onChange }: { value: number; onChange: (mb: number) => void }) {
  return (
    <div className="grid gap-2">
      <label className="text-xs text-muted-foreground">Memory</label>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {RAM_OPTIONS_MB.map((mb) => {
          const active = value === mb;
          return (
            <button
              key={mb}
              type="button"
              onClick={() => onChange(mb)}
              aria-pressed={active}
              className={`grid gap-0.5 rounded-xl p-3 text-left ring-1 transition-colors ${active ? 'ring-2 ring-foreground bg-foreground/5' : 'ring-border/60 hover:bg-foreground/5'}`}
            >
              <span className="text-sm font-medium text-foreground">{ramLabel(mb)}</span>
              <span className="text-xs text-muted-foreground tabular-nums">{moneyHour(perHourUsd(mb))}/hour</span>
              <span className="text-xs text-muted-foreground tabular-nums">{money(perMonthUsd(mb))}/month</span>
            </button>
          );
        })}
      </div>
      <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
        <HugeiconsIcon icon={Info} className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        <span>Billed by the hour while the app runs, from your credit balance. A sleeping app is not charged. Changing the size takes effect from that moment.</span>
      </p>
    </div>
  );
}
