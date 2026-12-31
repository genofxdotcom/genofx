import { useEffect, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { HugeiconsIcon } from '@hugeicons/react';
import { ArrowLeft01Icon as ArrowLeft, LinkSquare01Icon as ExternalLink, Rocket01Icon as Rocket } from '@hugeicons/core-free-icons';
import { useAuthFetch } from '@/hooks/useAuthFetch';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { localAppIcon } from '@/lib/marketplaceIcons';
import { DeployDialog } from '@/pages/MarketplacePage';

interface EnvField { key: string; label?: string; required?: boolean; type?: string }
interface DetailApp {
  id: string; name: string; slug: string; tagline?: string; description?: string; icon_url?: string;
  category?: string; docker_image: string; docker_tag?: string; default_port?: number; default_ram_mb?: number;
  repo_url?: string; env_schema?: EnvField[];
}

const monthly = (ram?: number) => (Math.max(1, Math.ceil((ram || 256) / 256)) * 4).toFixed(2);
const ramLabel = (ram?: number) => ((ram || 256) >= 1024 ? `${((ram || 256) / 1024).toFixed(1)} GB` : `${ram || 256} MB`);
const iconSrc = (url?: string) => (!url ? '' : /^https?:\/\//.test(url) ? url : `${(import.meta as any).env?.VITE_API_URL || 'https://api.genofx.com'}${url}`);

export default function MarketplaceDetailPage() {
  const { slug = '' } = useParams();
  const navigate = useNavigate();
  const authFetch = useAuthFetch();
  const [app, setApp] = useState<DetailApp | null | undefined>(undefined);
  const [deployOpen, setDeployOpen] = useState(false);
  const [params] = useSearchParams();
  // a Lumina 'Deploy' link lands here after sign-up with ?deploy=1: open the deploy dialog once the app loads
  useEffect(() => { if (app && params.get('deploy') === '1') setDeployOpen(true); }, [app, params]);

  useEffect(() => {
    setApp(undefined);
    authFetch(`/api/marketplace/${encodeURIComponent(slug)}`)
      .then(r => (r.ok ? r.json() : null))
      .then(d => setApp(d?.app || d || null))
      .catch(() => setApp(null));
  }, [authFetch, slug]);

  if (app === undefined) {
    return <div className="p-6 max-w-5xl mx-auto grid gap-4"><Skeleton className="h-48 rounded-2xl" /><Skeleton className="h-40 rounded-2xl" /></div>;
  }
  if (app === null) {
    return (
      <div className="p-6 max-w-5xl mx-auto grid gap-3">
        <p className="text-sm text-foreground">This app is not in the marketplace.</p>
        <Button variant="outline" size="sm" className="w-fit" onClick={() => navigate('/marketplace')}>Back to marketplace</Button>
      </div>
    );
  }

  const local = localAppIcon(app.name);
  const icon = local ? (local as string) : app.icon_url ? iconSrc(app.icon_url) : '';
  const fields = Array.isArray(app.env_schema) ? app.env_schema : [];
  const required = fields.filter(f => f.required);

  return (
    <div className="p-6 max-w-5xl mx-auto space-y-8">
      <button type="button" onClick={() => navigate('/marketplace')} className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <HugeiconsIcon icon={ArrowLeft} className="h-4 w-4" /> Marketplace
      </button>

      <section className="rounded-2xl p-6 md:p-8 flex flex-col md:flex-row md:items-center gap-6 bg-[#E7F0EA] dark:bg-[#1E2A23] ring-1 ring-black/5 dark:ring-white/5">
        <span className="h-20 w-20 rounded-2xl bg-white/80 flex items-center justify-center shrink-0 overflow-hidden" aria-hidden>
          {icon ? <img src={icon} alt="" className="h-[70%] w-[70%] object-contain" /> : <span className="text-2xl font-semibold text-foreground/70">{app.name.slice(0, 1)}</span>}
        </span>
        <div className="grid gap-2 flex-1 min-w-0">
          <h1 className="text-2xl font-semibold text-foreground">{app.name}</h1>
          {app.tagline && <p className="text-base text-foreground/80">{app.tagline}</p>}
          <p className="text-xs text-foreground/60">{app.category || 'Other'} · {app.docker_image}{app.docker_tag ? `:${app.docker_tag}` : ''}</p>
        </div>
        <Button size="lg" className="gap-2 shrink-0" onClick={() => setDeployOpen(true)}>
          <HugeiconsIcon icon={Rocket} className="h-4 w-4" /> Deploy
        </Button>
      </section>

      <div className="grid md:grid-cols-3 gap-8">
        <section className="md:col-span-2 space-y-3">
          <h2 className="text-sm font-semibold text-foreground">About</h2>
          <p className="text-sm text-foreground/80 leading-relaxed whitespace-pre-line">{app.description || app.tagline || 'No description yet.'}</p>
          {required.length > 0 && (
            <div className="pt-4 space-y-2">
              <h2 className="text-sm font-semibold text-foreground">Settings you set when you deploy</h2>
              <ul className="grid gap-1.5">
                {required.map(f => <li key={f.key} className="text-sm text-foreground/80"><span className="font-mono text-xs">{f.key}</span>{f.label ? ` · ${f.label}` : ''}</li>)}
              </ul>
            </div>
          )}
        </section>

        <aside className="rounded-2xl bg-muted/30 p-5 space-y-4 h-fit">
          <dl className="grid gap-3 text-sm">
            <div className="grid gap-0.5"><dt className="text-xs text-muted-foreground">From</dt><dd className="font-medium tabular-nums">${monthly(app.default_ram_mb)} a month</dd></div>
            <div className="grid gap-0.5"><dt className="text-xs text-muted-foreground">Memory</dt><dd className="font-medium tabular-nums">{ramLabel(app.default_ram_mb)}</dd></div>
            <div className="grid gap-0.5"><dt className="text-xs text-muted-foreground">Port</dt><dd className="font-medium tabular-nums">{app.default_port ?? 3000}</dd></div>
            <div className="grid gap-0.5"><dt className="text-xs text-muted-foreground">Setup</dt><dd className="font-medium">{required.length ? `${required.length} setting${required.length === 1 ? '' : 's'}` : 'None'}</dd></div>
          </dl>
          {app.repo_url && (
            <a href={app.repo_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-sm text-foreground/80 hover:underline">
              Source <HugeiconsIcon icon={ExternalLink} className="h-3.5 w-3.5" />
            </a>
          )}
        </aside>
      </div>

      <DeployDialog app={deployOpen ? (app as any) : null} open={deployOpen} onClose={() => setDeployOpen(false)} />
    </div>
  );
}
