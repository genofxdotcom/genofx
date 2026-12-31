/**
 * SecretsPage (Env store): every secret with the resources that receive it.
 *   - one secret = one encrypted value + an access list (all resources, a project, functions, Pages sites, hosting apps)
 *   - the same name can exist several times (e.g. STRIPE_KEY test + live) as long as a resource never gets it twice
 *   - each resource's own Env tab shows the same secrets, from its side
 * Values are never shown after saving.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { HugeiconsIcon } from '@hugeicons/react';
import { Add01Icon, Delete02Icon, LockKeyIcon, Search01Icon } from '@hugeicons/core-free-icons';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useAuthFetch } from '@/hooks/useAuthFetch';
import { useDialogs } from '@/components/dialogs/DialogsProvider';
import { PageHeader } from '@/components/services/ResourceList';
import { ServiceHero } from '@/components/services/ServiceHero';

interface Res { target: string; type: 'all' | 'project' | 'function' | 'site' | 'app'; name: string; project: string | null }
interface Secret { id: string; key: string; label?: string | null; masked: string; targets: string[]; access: Res[]; updated_at?: string }

const GROUP: [Res['type'], string][] = [['all', 'Everywhere'], ['project', 'Projects (all their resources)'], ['function', 'Functions'], ['site', 'Pages sites'], ['app', 'Hosting apps']];
const TYPE_LABEL: Record<string, string> = { all: 'All', project: 'Project', function: 'Function', site: 'Site', app: 'App' };

/** Grouped checkbox list of everything a secret can be given to. */
function AccessPicker({ resources, value, onChange }: { resources: Res[]; value: string[]; onChange: (v: string[]) => void }) {
  const [q, setQ] = useState('');
  const set = new Set(value);
  const toggle = (t: string) => {
    const next = new Set(set);
    if (next.has(t)) next.delete(t); else next.add(t);
    // 'everywhere' is exclusive: choosing it clears the specific picks; a specific pick clears it
    if (t === 'all') onChange(next.has('all') ? ['all'] : []);
    else { next.delete('all'); onChange([...next]); }
  };
  const shown = resources.filter((r) => !q || `${r.name} ${r.project || ''}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="grid gap-2">
      <div className="relative">
        <HugeiconsIcon icon={Search01Icon} className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter resources" aria-label="Filter resources" className="h-8 pl-8 text-sm" />
      </div>
      <div className="max-h-64 overflow-y-auto rounded-lg ring-1 ring-border p-2 grid gap-3">
        {GROUP.map(([type, label]) => {
          const items = shown.filter((r) => r.type === type);
          if (!items.length) return null;
          return (
            <fieldset key={type} className="grid gap-1">
              <legend className="text-xs font-medium text-muted-foreground mb-0.5">{label}</legend>
              {items.map((r) => (
                <label key={r.target} className="flex items-center gap-2 rounded px-1.5 py-1 text-sm hover:bg-muted/60 cursor-pointer min-w-0">
                  <Checkbox checked={set.has(r.target)} onCheckedChange={() => toggle(r.target)} />
                  <span className="truncate">{r.name}</span>
                  {r.project && <span className="ml-auto shrink-0 text-xs text-muted-foreground truncate max-w-[45%]">from {r.project}</span>}
                </label>
              ))}
            </fieldset>
          );
        })}
      </div>
      <p className="text-xs text-muted-foreground" aria-live="polite">
        {set.has('all') ? 'Every resource you own receives it.' : value.length ? `${value.length} selected.` : 'Not given to anything yet: no program receives it.'}
      </p>
    </div>
  );
}

export default function SecretsPage() {
  const authFetch = useAuthFetch();
  const { confirm } = useDialogs();
  const [secrets, setSecrets] = useState<Secret[] | null>(null);
  const [resources, setResources] = useState<Res[]>([]);
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<Secret | null>(null);
  const [form, setForm] = useState({ key: '', value: '', label: '', targets: ['all'] as string[] });
  const [access, setAccess] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const r = await authFetch('/api/secrets');
    const d = await r.json().catch(() => ({}));
    setSecrets(r.ok ? d.secrets || [] : []); setResources(d.resources || []);
  }, [authFetch]);
  useEffect(() => { load().catch(() => setSecrets([])); }, [load]);

  const applied = (d: { applied?: { applied?: boolean }[] }) => { const n = (d.applied || []).filter((a) => a.applied).length; return n ? `, applied to ${n} running program${n === 1 ? '' : 's'}` : ''; };

  const create = async () => {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(form.key)) { toast.error('Use letters, digits and _ (not starting with a digit)'); return; }
    setBusy(true);
    try {
      const r = await authFetch('/api/secrets', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: form.key, value: form.value, label: form.label || null, targets: form.targets }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { toast.error(d.error || 'Could not save'); return; }
      toast.success(`${form.key} saved${applied(d)}`);
      setAdding(false); setForm({ key: '', value: '', label: '', targets: ['all'] }); load();
    } finally { setBusy(false); }
  };
  const saveAccess = async () => {
    if (!editing) return;
    setBusy(true);
    try {
      const r = await authFetch(`/api/secrets/${editing.id}/access`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ targets: access }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { toast.error(d.error || 'Could not change access'); return; }
      toast.success(`Access updated${applied(d)}`); setEditing(null); load();
    } finally { setBusy(false); }
  };
  const remove = async (s: Secret) => {
    if (!(await confirm({ title: `Delete ${s.key}${s.label ? ` (${s.label})` : ''}?`, description: `${s.access.length ? `${s.access.map((a) => a.name).join(', ')} will stop receiving it. ` : ''}This cannot be undone.`, confirmText: 'Delete', variant: 'danger' }))) return;
    const r = await authFetch(`/api/secrets/${s.id}`, { method: 'DELETE' });
    if (r.ok) { toast.success(`${s.key} deleted`); load(); } else toast.error('Delete failed');
  };

  const shown = useMemo(() => (secrets || []).filter((s) => !q || `${s.key} ${s.label || ''} ${s.access.map((a) => a.name).join(' ')}`.toLowerCase().includes(q.toLowerCase())), [secrets, q]);
  const dup = useMemo(() => { const c: Record<string, number> = {}; for (const s of secrets || []) c[s.key] = (c[s.key] || 0) + 1; return c; }, [secrets]);

  return (
    <div className="p-6 max-w-5xl mx-auto space-y-5">
      <ServiceHero art="secrets" title="Secrets" />
      <PageHeader title="Secrets" subtitle="Encrypted values your programs receive as environment variables. Choose exactly which resources get each one."
        actions={<Button onClick={() => setAdding(true)} className="gap-1.5"><HugeiconsIcon icon={Add01Icon} className="h-4 w-4" /> New secret</Button>} />

      <div className="relative max-w-sm">
        <HugeiconsIcon icon={Search01Icon} className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name or resource" aria-label="Search secrets" className="h-9 pl-8 text-sm" />
      </div>

      {secrets === null ? <p className="text-sm text-muted-foreground">Loading…</p> : shown.length === 0 ? (
        <div className="rounded-xl ring-1 ring-border px-6 py-10 text-center grid gap-1.5 justify-items-center">
          <HugeiconsIcon icon={LockKeyIcon} className="h-6 w-6 text-muted-foreground" />
          <h2 className="text-sm font-semibold">{secrets.length ? 'No matching secrets' : 'No secrets yet'}</h2>
          <p className="text-sm text-muted-foreground max-w-md">Add API keys and tokens once; give them to the functions, sites and apps that need them. Code reads them as <code className="text-[12px]">process.env.NAME</code>.</p>
        </div>
      ) : (
        <ul className="rounded-xl ring-1 ring-border divide-y divide-border" aria-label="Secrets">
          {shown.map((s) => (
            <li key={s.id} className="px-4 py-3 grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
              <div className="grid gap-1.5 min-w-0">
                <div className="flex items-center gap-2 min-w-0">
                  <code className="text-[13px] font-medium">{s.key}</code>
                  {(s.label || dup[s.key] > 1) && <span className="rounded px-1.5 py-px text-xs ring-1 ring-border text-muted-foreground">{s.label || 'unlabelled'}</span>}
                  <span className="text-xs text-muted-foreground font-mono">{s.masked}</span>
                </div>
                <div className="flex flex-wrap gap-1.5" aria-label="Used by">
                  {s.access.length === 0
                    ? <span className="text-xs text-amber-600 dark:text-amber-400">Not given to any resource</span>
                    : s.access.map((a) => (
                      <span key={a.target} className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs ring-1 ring-border max-w-[260px]" title={a.project ? `from ${a.project}` : undefined}>
                        <span className="text-muted-foreground">{TYPE_LABEL[a.type] || a.type}</span><span className="truncate">{a.name}</span>
                      </span>
                    ))}
                </div>
              </div>
              <div className="flex gap-1.5 sm:justify-end">
                <Button variant="outline" size="sm" className="h-8 text-sm" onClick={() => { setEditing(s); setAccess(s.targets); }}>Edit access</Button>
                <Button variant="ghost" size="sm" className="h-8 w-8 p-0" onClick={() => remove(s)} aria-label={`Delete ${s.key}`}><HugeiconsIcon icon={Delete02Icon} className="h-4 w-4" /></Button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <Dialog open={adding} onOpenChange={(o) => { if (!busy) setAdding(o); }}>
        <DialogContent className="sm:max-w-lg grid-cols-[minmax(0,1fr)]">
          <DialogHeader><DialogTitle>New secret</DialogTitle><DialogDescription>Stored encrypted. You will not be able to see the value again.</DialogDescription></DialogHeader>
          <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); create(); }}>
            <div className="grid grid-cols-2 gap-2">
              <label className="grid gap-1 text-sm">Name<Input value={form.key} onChange={(e) => setForm({ ...form, key: e.target.value.toUpperCase() })} placeholder="STRIPE_KEY" className="font-mono" autoFocus /></label>
              <label className="grid gap-1 text-sm">Label <span className="sr-only">(optional)</span><Input value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} placeholder="live (optional)" /></label>
            </div>
            <label className="grid gap-1 text-sm">Value<Input type="password" autoComplete="off" value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })} className="font-mono" /></label>
            <div className="grid gap-1.5"><span className="text-sm">Give it to</span><AccessPicker resources={resources} value={form.targets} onChange={(t) => setForm({ ...form, targets: t })} /></div>
            <DialogFooter><Button type="button" variant="ghost" onClick={() => setAdding(false)}>Cancel</Button><Button type="submit" disabled={busy || !form.key || !form.value}>Save secret</Button></DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={!!editing} onOpenChange={(o) => { if (!o && !busy) setEditing(null); }}>
        <DialogContent className="sm:max-w-lg grid-cols-[minmax(0,1fr)]">
          <DialogHeader><DialogTitle>Who receives {editing?.key}</DialogTitle><DialogDescription>Running programs that gain or lose it are updated right away.</DialogDescription></DialogHeader>
          <AccessPicker resources={resources} value={access} onChange={setAccess} />
          <DialogFooter><Button variant="ghost" onClick={() => setEditing(null)}>Cancel</Button><Button onClick={saveAccess} disabled={busy}>Save access</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
