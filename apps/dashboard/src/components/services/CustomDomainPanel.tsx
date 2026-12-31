/**
 * CustomDomainPanel — add/verify/remove a custom domain for any service.
 * Talks to the unified /api/domains (service + ref_id). Once added, the domain is
 * auto-recognized by CORS backend-side — the user just points DNS and verifies.
 * Reusable across Pages, Functions, and Hosting detail views.
 */
import { HugeiconsIcon } from '@hugeicons/react';
import { CheckmarkSquare01Icon as Check, Copy01Icon as Copy, Delete01Icon as Trash2, GlobalIcon as Globe, RefreshIcon as RefreshCw } from '@hugeicons/core-free-icons';
import { useState, useEffect, useCallback } from 'react';
import { useAuthFetch } from '@/hooks/useAuthFetch';
import { useDialogs } from '@/components/dialogs/DialogsProvider';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { toast } from 'sonner';

interface DomainRow { id: string; domain: string; verified: boolean; cname_target?: string; }

export function CustomDomainPanel({ service, refId }: { service: 'pages' | 'functions' | 'hosting'; refId: string }) {
  const authFetch = useAuthFetch();
  const { confirm } = useDialogs();
  const [domains, setDomains] = useState<DomainRow[]>([]);
  const [cnameTarget, setCnameTarget] = useState<string | null>(null);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const r = await authFetch(`/api/domains?service=${service}&ref_id=${encodeURIComponent(refId)}`);
    if (r.ok) { const d = await r.json(); setDomains(d.domains || []); setCnameTarget(d.cname_target || null); }
  }, [authFetch, service, refId]);
  useEffect(() => { load(); }, [load]);

  const add = async () => {
    const domain = input.trim().toLowerCase();
    if (!domain) return;
    setBusy(true);
    try {
      const r = await authFetch('/api/domains', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ service, ref_id: refId, domain }) });
      const d = await r.json().catch(() => ({}));
      if (r.ok) { toast.success('Domain added — point your DNS, then verify'); setInput(''); load(); }
      else toast.error(d.error || 'Failed to add domain');
    } catch (e: any) { toast.error(e.message); } finally { setBusy(false); }
  };

  const verify = async (id: string) => {
    const r = await authFetch(`/api/domains/${id}/verify`, { method: 'POST' });
    const d = await r.json().catch(() => ({}));
    if (r.ok) { toast[d.verified ? 'success' : 'message'](d.verified ? 'Domain verified!' : 'Not pointing yet — check your DNS record'); load(); }
    else toast.error('Verify failed');
  };

  const remove = async (id: string) => {
    if (!(await confirm({ title: 'Remove custom domain?', description: 'This detaches the domain from this service.', confirmText: 'Remove', variant: 'danger' }))) return;
    const r = await authFetch(`/api/domains/${id}`, { method: 'DELETE' });
    if (r.ok) { toast.success('Removed'); load(); } else toast.error('Remove failed');
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <HugeiconsIcon icon={Globe} className="h-4 w-4 text-muted-foreground"  />
        <h4 className="text-sm font-medium">Custom domains</h4>
      </div>
      <p className="text-xs text-muted-foreground">
        Add your own domain. Point a CNAME at <code className="text-muted-foreground bg-accent/5 px-1 rounded">{cnameTarget || 'your service'}</code>, then verify. It's recognized everywhere automatically (including CORS).
      </p>

      <div className="flex gap-2">
        <Input placeholder="app.yourdomain.com" value={input} onChange={(e) => setInput(e.target.value)} className="h-9" onKeyDown={(e) => e.key === 'Enter' && add()} />
        <Button size="sm" onClick={add} disabled={busy} className="gap-1.5 shrink-0"><HugeiconsIcon icon={Globe} className="h-3.5 w-3.5"  /> Add</Button>
      </div>

      {domains.length > 0 && (
        <div className="space-y-2">
          {domains.map((d) => (
            <div key={d.id} className="flex items-center justify-between gap-2 rounded-lg border border-border/30 bg-card/20 px-3 py-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-medium truncate">{d.domain}</span>
                  {d.verified
                    ? <span className="text-[10px] px-1.5 py-0.5 rounded bg-green-500/15 text-green-500 flex items-center gap-1"><HugeiconsIcon icon={Check} className="h-3 w-3"  /> verified</span>
                    : <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-500">pending DNS</span>}
                </div>
                {d.cname_target && (
                  <button className="text-[10px] text-muted-foreground/70 hover:text-foreground flex items-center gap-1 mt-0.5" onClick={() => { navigator.clipboard.writeText(d.cname_target!); toast.success('CNAME target copied'); }}>
                    CNAME → {d.cname_target} <HugeiconsIcon icon={Copy} className="h-2.5 w-2.5"  />
                  </button>
                )}
              </div>
              <div className="flex items-center gap-1 shrink-0">
                {!d.verified && <Button size="sm" variant="ghost" onClick={() => verify(d.id)} className="h-7 gap-1 text-xs"><HugeiconsIcon icon={RefreshCw} className="h-3 w-3"  /> Verify</Button>}
                <button onClick={() => remove(d.id)} className="p-1.5 rounded text-muted-foreground/60 hover:text-red-400" title="Remove"><HugeiconsIcon icon={Trash2} className="h-3.5 w-3.5"  /></button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
