/**
 * StatCard — shared KPI stat card used across dashboard pages.
 *
 * Infra-grade styling (kumo-design + ui-ux-pro-max):
 * - hairline ring (ring-1 ring-border/60) instead of a border, no drop shadow
 * - sentence-case label, no letter-tracking, font-medium (not uppercase/bold)
 * - value uses font-semibold, tabular numerals for alignment
 * - 14px content baseline
 */
import { HugeiconsIcon } from '@hugeicons/react';
import type { IconSvgElement } from '@hugeicons/react';

interface StatCardProps {
  label: string;
  value: string | number;
  sub?: string;
  icon?: IconSvgElement;
  color?: string;      // Tailwind text-color class for the icon/value accent
  accent?: string;     // Alias for color (backwards compat)
}

export function StatCard({ label, value, sub, icon, color, accent }: StatCardProps) {
  const textColor = color || accent || '';
  return (
    <div className="rounded-xl bg-card/30 ring-1 ring-border/60 px-4 py-3.5">
      <div className="flex items-center gap-1.5">
        {icon && <HugeiconsIcon icon={icon} className={`h-3.5 w-3.5 ${textColor || 'text-muted-foreground'}`} />}
        <p className="text-xs text-muted-foreground font-medium">{label}</p>
      </div>
      <p className={`text-2xl font-semibold mt-1.5 tabular-nums ${textColor || 'text-foreground'}`}>{value}</p>
      {sub && <p className="text-xs text-muted-foreground/70 mt-0.5">{sub}</p>}
    </div>
  );
}
