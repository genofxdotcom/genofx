import { useEffect, useState } from 'react';
import { useAuthFetch } from '@/hooks/useAuthFetch';

export interface HostingRegion { code: string; name: string; country: string; cc: string; available: boolean; ready?: boolean }

/** Flags are SVG files (flag-icons, MIT) under /flags, keyed by country code. */
export const flagSrc = (cc?: string | null) => (cc ? `/flags/${cc}.svg` : '');

/** The region list from the API (with availability). Loaded once per page. */
export function useHostingRegions() {
  const authFetch = useAuthFetch();
  const [regions, setRegions] = useState<HostingRegion[] | null>(null);
  useEffect(() => {
    let live = true;
    authFetch('/api/hosting/regions')
      .then((r) => (r.ok ? r.json() : { regions: [] }))
      .then((d) => { if (live) setRegions(d.regions || []); })
      .catch(() => { if (live) setRegions([]); });
    return () => { live = false; };
  }, [authFetch]);
  return regions;
}

/** Choose where the app runs. "Automatic" (the default) picks any node; a region places the app only there. */
export function RegionPicker({ value, onChange }: { value: string; onChange: (code: string) => void }) {
  const regions = useHostingRegions();
  const card = (active: boolean, disabled: boolean) =>
    `flex items-center gap-3 rounded-xl p-2.5 text-left ring-1 transition-colors ${
      active ? 'ring-2 ring-foreground bg-foreground/5' : 'ring-border/60 hover:bg-foreground/5'
    } ${disabled ? 'opacity-50 cursor-not-allowed hover:bg-transparent' : ''}`;
  return (
    <div className="grid gap-2">
      <label className="text-xs text-muted-foreground">Region</label>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <button type="button" onClick={() => onChange('')} className={card(value === '', false)} aria-pressed={value === ''}>
          <span className="grid h-7 w-10 place-items-center rounded-md bg-muted/60 text-[10px] font-medium text-muted-foreground">Auto</span>
          <span className="min-w-0 grid">
            <span className="text-sm font-medium text-foreground">Automatic</span>
            <span className="text-xs text-muted-foreground">Best available</span>
          </span>
        </button>
        {(regions || []).map((r) => (
          <button
            key={r.code}
            type="button"
            disabled={!r.available}
            onClick={() => onChange(r.code)}
            className={card(value === r.code, !r.available)}
            aria-pressed={value === r.code}
            title={r.available ? `${r.name}, ${r.country}` : `${r.name} is not available yet`}
          >
            <img src={flagSrc(r.cc)} alt="" className="h-7 w-10 rounded-sm object-cover ring-1 ring-black/5" />
            <span className="min-w-0 grid">
              <span className="text-sm font-medium text-foreground truncate">{r.name}</span>
              <span className="text-xs text-muted-foreground truncate">{r.ready === false ? `${r.country} · starts in about 5 min` : r.country}</span>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

/** The region of a running app, shown on its detail page. */
export function RegionValue({ code }: { code?: string | null }) {
  const regions = useHostingRegions();
  const r = regions?.find((x) => x.code === code);
  if (!code) return <span className="text-muted-foreground">Automatic</span>;
  if (!r) return <span className="font-mono text-xs">{code}</span>;
  return (
    <span className="inline-flex items-center gap-2">
      <img src={flagSrc(r.cc)} alt="" className="h-4 w-6 rounded-sm object-cover ring-1 ring-black/5" />
      <span>{r.name}, {r.country}</span>
    </span>
  );
}
