import type { ReactNode } from 'react';
import { HugeiconsIcon } from '@hugeicons/react';
import { MagicWand01Icon, Tick02Icon } from '@hugeicons/core-free-icons';

export type PickerOption = { value: string; label: string };

/**
 * Framework (or runtime) choice as tiles. "Auto-detect" is the first tile and the default: it reads the repository
 * and says what it found. Choosing a tile fixes the choice. The icon of each option comes from renderIcon.
 */
export function FrameworkPicker({ value, onChange, options, detectedLabel, renderIcon, columns = 4, autoHint }: {
  value: string;
  onChange: (value: string) => void;
  options: PickerOption[];
  detectedLabel?: string | null;
  renderIcon: (value: string) => ReactNode;
  columns?: 3 | 4;
  autoHint?: string;
}) {
  const tile = (selected: boolean) =>
    `relative flex flex-col items-center gap-2 rounded-xl px-2 py-3 text-center transition-colors ${
      selected ? 'bg-primary/10 ring-2 ring-primary' : 'bg-card ring-1 ring-border/60 hover:ring-border'}`;
  return (
    <div className="grid gap-2">
      <div className={`grid gap-2 ${columns === 3 ? 'grid-cols-3' : 'grid-cols-3 sm:grid-cols-4'}`} role="radiogroup" aria-label="Framework">
        <button type="button" role="radio" aria-checked={value === 'auto'} onClick={() => onChange('auto')} className={tile(value === 'auto')}>
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-muted/40 ring-1 ring-border/50">
            <HugeiconsIcon icon={MagicWand01Icon} className="h-4 w-4 text-primary" />
          </span>
          <span className="text-xs font-medium text-foreground">Auto-detect</span>
          <span className="text-[11px] leading-tight text-muted-foreground">
            {detectedLabel ? `Found: ${detectedLabel}` : autoHint || 'Read from the repository'}
          </span>
          {value === 'auto' && <HugeiconsIcon icon={Tick02Icon} className="absolute right-1.5 top-1.5 h-3.5 w-3.5 text-primary" />}
        </button>
        {options.map((o) => (
          <button key={o.value} type="button" role="radio" aria-checked={value === o.value} onClick={() => onChange(o.value)} className={tile(value === o.value)}>
            <span className="flex h-8 w-8 items-center justify-center">{renderIcon(o.value)}</span>
            <span className="text-xs font-medium text-foreground leading-tight">{o.label}</span>
            {value === o.value && <HugeiconsIcon icon={Tick02Icon} className="absolute right-1.5 top-1.5 h-3.5 w-3.5 text-primary" />}
          </button>
        ))}
      </div>
    </div>
  );
}
