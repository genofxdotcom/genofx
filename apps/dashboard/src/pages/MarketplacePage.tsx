/**
 * MarketplacePage — curated open-source apps with deploy flow.
 *
 * Layout:
 *  - Grainy banner rotating featured apps.
 *  - Category grids of app cards.
 *  - Click "Host" → opens deploy dialog (name/RAM/env/deploy).
 */
import { HugeiconsIcon } from '@hugeicons/react';
import { LinkSquare01Icon as ExternalLink, PauseIcon as Pause, PlayIcon as Play, Rocket01Icon as Rocket, Search01Icon as Search, Store01Icon as Store } from '@hugeicons/core-free-icons';
import { useState, useEffect, useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuthFetch } from '@/hooks/useAuthFetch';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { toast } from 'sonner';
import { localAppIcon } from '@/lib/marketplaceIcons';
import { MarketplaceHero } from '@/components/marketplace/MarketplaceHero';
import { RegionPicker } from '@/components/hosting/RegionPicker';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from '@/components/ui/dialog';

interface EnvField {
  key: string; label: string; type: 'text' | 'password' | 'url' | 'boolean' | 'select'; required: boolean;
  default?: string; description?: string; options?: string[];
}
interface MarketApp {
  id: string; name: string; slug: string; tagline?: string; description?: string;
  icon_url?: string; category?: string; docker_image: string; docker_tag?: string; default_port?: number;
  default_ram_mb?: number; repo_url?: string; featured?: boolean; env_schema?: EnvField[];
}

function iconSrc(url?: string): string {
  if (!url) return '';
  if (/^https?:\/\//.test(url)) return url;
  const base = (import.meta as any).env?.VITE_API_URL || 'https://api.genofx.com';
  return `${base}${url}`;
}

function randomSecret(len = 48) {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  return Array.from({ length: len }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
}

export function DeployDialog({ app, open, onClose }: { app: MarketApp | null; open: boolean; onClose: () => void }) {
  const authFetch = useAuthFetch();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [ram, setRam] = useState(256);
  const [region, setRegion] = useState('');
  const [env, setEnv] = useState<Record<string, string>>({});
  const [deploying, setDeploying] = useState(false);
  // Look up app within dialog so we can read env_schema even if parent only passes a light object.
  const [fullApp, setFullApp] = useState<MarketApp | null>(null);

  useEffect(() => {
    if (!app) { setFullApp(null); return; }
    setName(app.slug.replace(/-/g, ''));
    setRam(app.default_ram_mb || 256);
    setDeploying(false);
    // Fetch full app details including env_schema
    authFetch(`/api/marketplace/${app.slug}`)
      .then(r => r.ok ? r.json() : null)
      .then(d => {
        if (!d?.app) return;
        setFullApp(d.app);
        const schema: EnvField[] = Array.isArray(d.app.env_schema) ? d.app.env_schema : [];
        const initial: Record<string, string> = {};
        schema.forEach(f => {
          if (f.default !== undefined && f.default !== '') initial[f.key] = String(f.default);
          else if (f.type === 'password') initial[f.key] = randomSecret();
          else if (f.key === 'APP_SECRET') initial[f.key] = randomSecret();
        });
        setEnv(initial);
      })
      .catch(() => setFullApp(app));
  }, [app?.slug]);

  const schema: EnvField[] = Array.isArray(fullApp?.env_schema) ? (fullApp!.env_schema as EnvField[]) : [];
  const displayApp = fullApp || app;
  const domainPreview = `${name}.genofx.app`;

  const handleDeploy = async () => {
    if (!displayApp || !name.trim()) return;
    // Validate required env vars
    for (const f of schema) {
      if (f.required && (!env[f.key] || env[f.key].trim() === '')) {
        toast.error(`${f.label} is required`); return;
      }
    }
    setDeploying(true);
    try {
      const r = await authFetch(`/api/marketplace/${displayApp.slug}/deploy`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name.trim(), ram_limit_mb: ram, env, region: region || undefined }),
      });
      const d = await r.json().catch(() => ({}));
      if (r.ok) { toast.success(`Deploying ${displayApp.name}…`); onClose(); navigate(`/hosting/${d.app_id}`); }
      else { toast.error(d.error || 'Deploy failed'); setDeploying(false); }
    } catch (e: any) { toast.error(e.message); setDeploying(false); }
  };

  if (!displayApp) return null;

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {displayApp.icon_url ? <img src={iconSrc(displayApp.icon_url)} alt="" className="h-5 w-5 object-contain" /> : <HugeiconsIcon icon={Store} className="h-5 w-5"  />}
            Deploy {displayApp.name}
          </DialogTitle>
          <DialogDescription>{displayApp.tagline || displayApp.description || 'One-click deploy to real infrastructure.'}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-2 max-h-[60vh] overflow-y-auto pr-1">
          {/* Subdomain */}
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-muted-foreground">Subdomain</label>
            <div className="flex items-center gap-2">
              <Input value={name} onChange={e => setName(e.target.value.replace(/[^a-zA-Z0-9-]/g, '').toLowerCase())} placeholder="my-app" className="flex-1" />
              <span className="text-sm text-muted-foreground shrink-0">.genofx.app</span>
            </div>
            <p className="text-[10px] text-muted-foreground/60">Preview: <span className="text-foreground/80">https://{domainPreview}</span></p>
          </div>

          {/* RAM */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-medium text-muted-foreground">RAM — {ram} MB</label>
              <span className="text-[10px] text-muted-foreground/80">~${(Math.ceil(ram / 256) * 3.5).toFixed(2)}/mo</span>
            </div>
            <input type="range" min={128} max={2048} step={128} value={ram} onChange={e => setRam(parseInt(e.target.value))}
              className="w-full h-1.5 rounded-lg appearance-none bg-muted accent-primary cursor-pointer" />
            <div className="flex justify-between text-[10px] text-muted-foreground/60"><span>128</span><span>512</span><span>2048 MB</span></div>
            <p className="text-[10px] text-muted-foreground/60">Billed from your credit balance. Free tier: first 256MB is free (auto-sleeps when idle).</p>
          </div>

          <RegionPicker value={region} onChange={setRegion} />

          {/* Environment variables */}
          {schema.length > 0 && (
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <div className="h-px flex-1 bg-border/40" />
                <span className="text-xs font-medium text-muted-foreground">Environment</span>
                <div className="h-px flex-1 bg-border/40" />
              </div>
              {schema.map(f => (
                <div key={f.key} className="space-y-1">
                  <label className="text-xs font-medium text-muted-foreground flex items-center gap-1">
                    {f.label}
                    {f.required && <span className="text-red-400">*</span>}
                  </label>
                  {f.type === 'select' ? (
                    <select value={env[f.key] || ''} onChange={e => setEnv({ ...env, [f.key]: e.target.value })}
                      className="w-full h-9 rounded-md border border-input bg-background px-2.5 text-xs focus:outline-none focus:ring-1 focus:ring-ring">
                      {(f.options || []).map(o => <option key={o} value={o}>{o}</option>)}
                    </select>
                  ) : f.type === 'boolean' ? (
                    <select value={env[f.key] || 'false'} onChange={e => setEnv({ ...env, [f.key]: e.target.value })}
                      className="w-full h-9 rounded-md border border-input bg-background px-2.5 text-xs focus:outline-none focus:ring-1 focus:ring-ring">
                      <option value="true">true</option><option value="false">false</option>
                    </select>
                  ) : (
                    <div className="relative">
                      <Input
                        type={f.type === 'password' ? 'password' : 'text'}
                        value={env[f.key] || ''}
                        onChange={e => setEnv({ ...env, [f.key]: e.target.value })}
                        placeholder={f.default || ''}
                        className="text-xs pr-7"
                      />
                      {f.type === 'password' && (
                        <button
                          onClick={() => setEnv({ ...env, [f.key]: randomSecret() })}
                          className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 rounded hover:bg-muted text-muted-foreground/60 hover:text-foreground transition-colors"
                          title="Regenerate secret"
                        >
                          <HugeiconsIcon icon={Rocket} className="h-3 w-3"  />
                        </button>
                      )}
                    </div>
                  )}
                  {f.description && <p className="text-[10px] text-muted-foreground/60 leading-relaxed">{f.description}</p>}
                </div>
              ))}
              {schema.some(f => f.key === 'DATABASE_URL') && (
                <p className="text-[10px] text-amber-400/80 leading-relaxed bg-amber-500/5 border border-amber-500/15 rounded-md px-2.5 py-2">
                  This app needs a database. You can use an external DB, or deploy our PostgreSQL app first and point the URL there.
                </p>
              )}
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="ghost" size="sm" onClick={onClose} disabled={deploying}>Cancel</Button>
          <Button size="sm" onClick={handleDeploy} disabled={deploying || !name.trim()} className="gap-1.5">
            {deploying ? <div className="h-3.5 w-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" /> : <HugeiconsIcon icon={Rocket} className="h-3.5 w-3.5"  />}
            Deploy
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ─── App card ────────────────────────────────────────────────────────
// Hosting is billed per 256 MB block of memory per month (backend: METER_RATES.hosting_ram, $4.00 / block).
const monthlyUsd = (ramMb?: number) => (Math.max(1, Math.ceil((ramMb || 256) / 256)) * 4).toFixed(2);   // $4.00 per 256 MB a month (2026-12-22)
const ramLabel = (ramMb?: number) => ((ramMb || 256) >= 1024 ? `${((ramMb || 256) / 1024).toFixed((ramMb || 256) % 1024 ? 1 : 0)} GB` : `${ramMb || 256} MB`);


// ─── Layout: horizontal cards, featured row, category shelves ────────
// Each tint has a light and a dark value. Text stays on the theme's foreground colours.
const TINTS: Array<{ light: string; dark: string }> = [
  { light: '#E7F0EA', dark: '#1E2A23' }, // sage
  { light: '#F4EDE1', dark: '#2A261E' }, // sand
  { light: '#E3EFF8', dark: '#1D2831' }, // sky
  { light: '#F5E6DC', dark: '#2C221D' }, // clay
  { light: '#EEF0DF', dark: '#252A1B' }, // moss
  { light: '#E9E6F4', dark: '#242133' }, // mist
];
const CATEGORY_LABEL: Record<string, string> = {
  'ai-ml': 'AI and machine learning', analytics: 'Analytics', automation: 'Automation', backend: 'Backend',
  cms: 'Content', communication: 'Communication', 'dev-tools': 'Developer tools', media: 'Media',
  monitoring: 'Monitoring', productivity: 'Productivity', security: 'Security', social: 'Social', storage: 'Storage',
};
function tintFor(category?: string) {
  let h = 0;
  for (const ch of category || 'other') h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return TINTS[h % TINTS.length];
}

/** The app's icon on a white chip (logos are drawn for light backgrounds, so the chip stays white in both themes). */
function AppMark({ app, className }: { app: MarketApp; className: string }) {
  const local = localAppIcon(app.name);
  const src = local ? (local as string) : app.icon_url ? iconSrc(app.icon_url) : '';
  return (
    <span className={`${className} rounded-xl bg-white flex items-center justify-center shrink-0 overflow-hidden ring-1 ring-black/5`} aria-hidden>
      {src ? <img src={src} alt="" className="h-[70%] w-[70%] object-contain" /> : <span className="text-sm font-semibold text-zinc-700">{app.name.slice(0, 1)}</span>}
    </span>
  );
}

/** One horizontal card: the icon on the left, name, tagline and price on the right. */
function AppCard({ app, featured, onOpen, className = '' }: { app: MarketApp; featured?: boolean; onOpen: () => void; className?: string }) {
  const tint = tintFor(app.category);
  return (
    <button
      type="button"
      onClick={onOpen}
      className={`group flex items-center gap-4 rounded-2xl p-4 text-left ring-1 ring-black/5 dark:ring-white/5 transition-transform duration-200 motion-reduce:transition-none hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-foreground/40 ${className}`}
    >
      <span className={`absolute inset-0 rounded-2xl -z-0 dark:hidden`} style={{ backgroundColor: tint.light }} aria-hidden />
      <span className={`absolute inset-0 rounded-2xl -z-0 hidden dark:block`} style={{ backgroundColor: tint.dark }} aria-hidden />
      <AppMark app={app} className={featured ? 'h-14 w-14 relative' : 'h-12 w-12 relative'} />
      <span className="relative min-w-0 grid gap-0.5">
        <span className={`${featured ? 'text-base' : 'text-sm'} font-semibold text-foreground truncate`}>{app.name}</span>
        {app.tagline && <span className="text-xs text-foreground/70 line-clamp-2">{app.tagline}</span>}
        <span className="mt-1 text-xs text-foreground/60 tabular-nums">From ${monthlyUsd(app.default_ram_mb)} a month</span>
      </span>
    </button>
  );
}

export default function MarketplacePage() {
  const authFetch = useAuthFetch();
  const navigate = useNavigate();
  const [apps, setApps] = useState<MarketApp[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');

  useEffect(() => {
    authFetch('/api/marketplace')
      .then(r => (r.ok ? r.json() : { apps: [] }))
      .then(d => setApps(d.apps || []))
      .catch(() => setApps([]))
      .finally(() => setLoading(false));
  }, [authFetch]);

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s ? apps.filter(a => `${a.name} ${a.tagline || ''} ${a.category || ''}`.toLowerCase().includes(s)) : apps;
  }, [apps, q]);

  const featured = useMemo(() => {
    const f = filtered.filter(a => a.featured);
    return (f.length >= 3 ? f : filtered).slice(0, 3);
  }, [filtered]);

  const shelves = useMemo(() => {
    const featuredIds = new Set(featured.map(a => a.id));
    const map = new Map<string, MarketApp[]>();
    for (const a of filtered) {
      if (q.trim() === '' && featuredIds.has(a.id)) continue;
      const cat = a.category || 'other';
      if (!map.has(cat)) map.set(cat, []);
      map.get(cat)!.push(a);
    }
    return [...map.entries()].sort((a, b) => (CATEGORY_LABEL[a[0]] || a[0]).localeCompare(CATEGORY_LABEL[b[0]] || b[0]));
  }, [filtered, featured, q]);

  const open = (a: MarketApp) => navigate(`/marketplace/${a.slug}`);

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-10">
      <MarketplaceHero count={apps.length} />
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="relative w-full sm:w-72">
          <HugeiconsIcon icon={Search} className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground/60 z-10" />
          <Input value={q} onChange={e => setQ(e.target.value)} placeholder="Search apps" aria-label="Search apps" className="w-full h-9 pl-9 pr-3" />
        </div>
      </header>

      {loading ? (
        <div className="grid gap-4 md:grid-cols-3">
          {[0, 1, 2].map(i => <Skeleton key={i} className="h-24 rounded-2xl" />)}
        </div>
      ) : apps.length === 0 ? (
        <div className="text-center py-16 rounded-2xl bg-muted/30 space-y-2">
          <HugeiconsIcon icon={Store} className="h-8 w-8 mx-auto text-muted-foreground/50" />
          <p className="text-sm text-foreground">No apps are listed yet.</p>
        </div>
      ) : filtered.length === 0 ? (
        <p className="text-sm text-muted-foreground">No app matches “{q}”.</p>
      ) : (
        <>
          {q.trim() === '' && featured.length > 0 && (
            <section aria-label="Featured apps" className="grid gap-4 md:grid-cols-3">
              {featured.map(a => (
                <AppCard key={a.id} app={a} featured onOpen={() => open(a)} className="relative min-h-[6.5rem]" />
              ))}
            </section>
          )}

          {shelves.map(([cat, list]) => (
            <section key={cat} className="space-y-3" aria-label={CATEGORY_LABEL[cat] || cat}>
              <div className="flex items-baseline justify-between">
                <h2 className="text-sm font-semibold text-foreground">{CATEGORY_LABEL[cat] || cat}</h2>
                <span className="text-xs text-muted-foreground tabular-nums">{list.length}</span>
              </div>
              <div className="flex gap-3 overflow-x-auto pb-2 snap-x snap-mandatory [scrollbar-width:thin]">
                {list.map(a => (
                  <AppCard key={a.id} app={a} onOpen={() => open(a)} className="relative w-72 shrink-0 snap-start" />
                ))}
              </div>
            </section>
          ))}
        </>
      )}
    </div>
  );
}
