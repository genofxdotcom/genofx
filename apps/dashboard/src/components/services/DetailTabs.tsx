/**
 * DetailTabs — the section tabs of a service detail page (shared by Functions, Pages and Hosting).
 * Each section has its own accent: the active tab is tinted and underlined in it, and its icon carries the colour.
 * Render inside a <Tabs> root (this renders only the TabsList and its triggers).
 */
import { HugeiconsIcon } from '@hugeicons/react';
import { TabsList, TabsTrigger } from '@/components/ui/tabs';

// accent is optional. Default: neutral (foreground), so detail tabs share one look. Set it only for a real meaning.
export type DetailTabDef = { value: string; label: string; icon?: any; accent?: string };

export function DetailTabsList({ tabs, ariaLabel = 'Sections' }: { tabs: DetailTabDef[]; ariaLabel?: string }) {
  return (
    <TabsList aria-label={ariaLabel} className="overflow-x-auto">
      {tabs.map((t) => (
        <TabsTrigger
          key={t.value}
          value={t.value}
          className="gap-1.5 whitespace-nowrap data-[state=active]:[color:var(--tab-accent)] data-[state=active]:shadow-[inset_0_-2px_0_var(--tab-accent)]"
          style={{ ['--tab-accent' as any]: t.accent ?? 'hsl(var(--foreground))' }}
        >
          {t.icon && <HugeiconsIcon icon={t.icon} className="h-3.5 w-3.5" />}
          {t.label}
        </TabsTrigger>
      ))}
    </TabsList>
  );
}
