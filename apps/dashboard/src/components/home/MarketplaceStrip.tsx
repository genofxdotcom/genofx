/**
 * MarketplaceStrip — "peek-a-boo" app cards on the homepage. Each card sits partly below the row and
 * rises on hover or keyboard focus. Clicking opens the marketplace, where the Host flow starts.
 */
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuthFetch } from "@/hooks/useAuthFetch";
import { localAppIcon } from "@/lib/marketplaceIcons";
import { asArray } from "@/components/SectionGuard";

type App = { id: string; name: string; slug: string; tagline?: string; category?: string; default_ram_mb?: number; featured?: boolean };

export function MarketplaceStrip() {
  const authFetch = useAuthFetch();
  const navigate = useNavigate();
  const [apps, setApps] = useState<App[] | null>(null);

  useEffect(() => {
    authFetch("/api/marketplace").then((r) => (r.ok ? r.json() : null)).then((d) => setApps(asArray<App>(d?.apps))).catch(() => setApps([]));
  }, [authFetch]);

  const shown = (apps || [])
    .slice()
    .sort((a, b) => Number(!!b.featured) - Number(!!a.featured))
    .slice(0, 12);

  if (apps && shown.length === 0) return null;

  return (
    <section aria-labelledby="home-market" className="grid gap-3">
      <div className="flex items-baseline justify-between">
        <h2 id="home-market" className="text-base font-semibold">Deploy an open-source app in one step</h2>
        <button type="button" onClick={() => navigate("/marketplace")} className="text-sm text-muted-foreground hover:text-foreground">See all {apps?.length ?? ""}</button>
      </div>
      <ul className="flex gap-3 overflow-x-auto pb-6 pt-2 [scrollbar-width:none]">
        {shown.map((a) => {
          const icon = localAppIcon(a.name);
          return (
            <li key={a.id} className="shrink-0">
              <button
                type="button"
                onClick={() => navigate("/marketplace")}
                className="peek-card group flex w-44 flex-col gap-3 rounded-xl bg-card p-4 text-left ring-1 ring-border/60 shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                aria-label={`${a.name}: ${a.tagline || a.category || "open-source app"}`}
              >
                <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-muted/50 ring-1 ring-border/50">
                  {icon ? (
                    <img src={icon} alt="" className="h-6 w-6" />
                  ) : (
                    <span className="text-sm font-semibold text-foreground/80">{a.name.charAt(0).toUpperCase()}</span>
                  )}
                </span>
                <span className="grid gap-0.5">
                  <span className="text-sm font-medium text-foreground">{a.name}</span>
                  <span className="line-clamp-2 text-xs text-muted-foreground">{a.tagline || a.category}</span>
                </span>
                <span className="text-xs text-muted-foreground">from ${(Math.max(1, Math.ceil((a.default_ram_mb || 256) / 256)) * 3.5).toFixed(2)}/mo</span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
