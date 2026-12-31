/**
 * KV: key-value namespaces (the KV service, /api/kv).
 * Left: the namespaces. Right: the keys of the selected namespace, with the value of the selected key.
 * Values are shown and edited as text. A key may have an expiry (set in seconds from now).
 */
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { HugeiconsIcon } from '@hugeicons/react';
import { Add01Icon, Delete02Icon, Key01Icon } from '@hugeicons/core-free-icons';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Skeleton } from '@/components/ui/skeleton';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useAuthFetch } from '@/hooks/useAuthFetch';
import { PageHeader } from '@/components/services/ResourceList';
import { ServiceHero } from '@/components/services/ServiceHero';

interface Namespace { id: string; title: string; key_count: number; created_at: string }
interface KeyRow { name: string; expiration: number | null }

export default function KvPage() {
  const authFetch = useAuthFetch();
  const [namespaces, setNamespaces] = useState<Namespace[] | null>(null);
  const [selected, setSelected] = useState<Namespace | null>(null);
  const [keys, setKeys] = useState<KeyRow[] | null>(null);
  const [prefix, setPrefix] = useState('');
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [value, setValue] = useState('');
  const [editing, setEditing] = useState(false);
  const [newKey, setNewKey] = useState('');
  const [ttl, setTtl] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);

  const loadNamespaces = useCallback(async () => {
    const r = await authFetch('/api/kv/namespaces');
    const d = await r.json().catch(() => ({}));
    setNamespaces(d.namespaces || []);
  }, [authFetch]);

  useEffect(() => { loadNamespaces(); }, [loadNamespaces]);

  const loadKeys = useCallback(async (ns: Namespace, pre: string) => {
    setKeys(null);
    const r = await authFetch(`/api/kv/namespaces/${ns.id}/keys?prefix=${encodeURIComponent(pre)}&limit=200`);
    const d = await r.json().catch(() => ({}));
    setKeys(d.keys || []);
  }, [authFetch]);

  useEffect(() => { if (selected) loadKeys(selected, prefix); }, [selected, prefix, loadKeys]);

  const open = async (key: string) => {
    if (!selected) return;
    const r = await authFetch(`/api/kv/namespaces/${selected.id}/values/${key.split('/').map(encodeURIComponent).join('/')}`);
    setActiveKey(key); setEditing(false);
    setValue(r.ok ? await r.text() : '');
  };

  const save = async () => {
    if (!selected) return;
    const key = editing ? activeKey : newKey.trim();
    if (!key) return toast.error('Give the key a name.');
    const q = ttl.trim() ? `?expirationTtl=${encodeURIComponent(ttl.trim())}` : '';
    setBusy(true);
    const r = await authFetch(`/api/kv/namespaces/${selected.id}/values/${key.split('/').map(encodeURIComponent).join('/')}${q}`, {
      method: 'PUT', headers: { 'Content-Type': 'text/plain; charset=utf-8' }, body: value,
    });
    setBusy(false);
    const d = await r.json().catch(() => ({}));
    if (!r.ok) return toast.error(d.error || 'Could not save the value.');
    toast.success('Saved');
    setActiveKey(key); setEditing(false); setNewKey(''); setTtl('');
    loadKeys(selected, prefix);
  };

  const remove = async (key: string) => {
    if (!selected) return;
    const r = await authFetch(`/api/kv/namespaces/${selected.id}/values/${key.split('/').map(encodeURIComponent).join('/')}`, { method: 'DELETE' });
    if (!r.ok) return toast.error('Could not delete the key.');
    if (activeKey === key) setActiveKey(null);
    loadKeys(selected, prefix);
  };

  const createNamespace = async () => {
    if (!title.trim()) return;
    setBusy(true);
    const r = await authFetch('/api/kv/namespaces', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: title.trim() }) });
    setBusy(false);
    const d = await r.json().catch(() => ({}));
    if (!r.ok) return toast.error(d.error || 'Could not create the namespace.');
    setCreateOpen(false); setTitle('');
    await loadNamespaces();
    setSelected(d.namespace);
  };

  const deleteNamespace = async (ns: Namespace) => {
    if (!window.confirm(`Delete "${ns.title}" and all its keys? This cannot be undone.`)) return;
    const r = await authFetch(`/api/kv/namespaces/${ns.id}`, { method: 'DELETE' });
    if (!r.ok) return toast.error('Could not delete the namespace.');
    if (selected?.id === ns.id) { setSelected(null); setKeys(null); setActiveKey(null); }
    loadNamespaces();
  };

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      <ServiceHero art="kv" title="KV" />
      <PageHeader
        title="Namespaces"
        subtitle="Read and written by name, with optional expiry. Each Worker binding gets its own namespace."
        actions={<Button onClick={() => setCreateOpen(true)} className="gap-1.5"><HugeiconsIcon icon={Add01Icon} className="h-4 w-4" /> New namespace</Button>}
      />

      <div className="grid md:grid-cols-[16rem_1fr] gap-6">
        <aside className="space-y-1">
          {namespaces === null ? <Skeleton className="h-10 w-full" /> : namespaces.length === 0 ? (
            <p className="text-sm text-muted-foreground">No namespaces yet. Create one, or deploy a Worker with a KV binding.</p>
          ) : namespaces.map((ns) => (
            <div key={ns.id} className={`group flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm cursor-pointer ${selected?.id === ns.id ? 'bg-muted/60 text-foreground' : 'text-foreground/80 hover:bg-muted/40'}`} onClick={() => { setSelected(ns); setActiveKey(null); setPrefix(''); }}>
              <span className="min-w-0 truncate">
                <span className="block truncate">{ns.title}</span>
                <span className="block text-xs text-muted-foreground tabular-nums">{ns.key_count} keys</span>
              </span>
              <button type="button" aria-label={`Delete ${ns.title}`} onClick={(e) => { e.stopPropagation(); deleteNamespace(ns); }} className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 p-1 text-muted-foreground hover:text-foreground">
                <HugeiconsIcon icon={Delete02Icon} className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </aside>

        <section className="min-w-0 space-y-4">
          {!selected ? (
            <div className="rounded-2xl bg-muted/30 p-10 text-center">
              <HugeiconsIcon icon={Key01Icon} className="h-8 w-8 mx-auto text-muted-foreground/60" />
              <p className="mt-3 text-sm text-foreground">Pick a namespace to see its keys.</p>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-3">
                <Input value={prefix} onChange={(e) => setPrefix(e.target.value)} placeholder="Filter by prefix" aria-label="Filter keys by prefix" className="h-9 w-full sm:w-64" />
                <Button variant="outline" size="sm" onClick={() => { setEditing(false); setActiveKey(null); setValue(''); setNewKey(''); }} className="gap-1.5"><HugeiconsIcon icon={Add01Icon} className="h-3.5 w-3.5" /> New key</Button>
              </div>

              {keys === null ? <Skeleton className="h-40 w-full" /> : keys.length === 0 ? (
                <p className="text-sm text-muted-foreground">No keys{prefix ? ' with that prefix' : ''}.</p>
              ) : (
                <ul className="divide-y divide-border/60 rounded-xl bg-muted/20">
                  {keys.map((k) => (
                    <li key={k.name} className="flex items-center justify-between gap-3 px-4 py-2.5">
                      <button type="button" onClick={() => open(k.name)} className={`min-w-0 truncate text-left text-sm font-mono ${activeKey === k.name ? 'text-foreground' : 'text-foreground/80 hover:text-foreground'}`}>{k.name}</button>
                      <span className="flex items-center gap-3 shrink-0">
                        {k.expiration && <span className="text-xs text-muted-foreground">expires {new Date(k.expiration * 1000).toLocaleString()}</span>}
                        <button type="button" aria-label={`Delete ${k.name}`} onClick={() => remove(k.name)} className="p-1 text-muted-foreground hover:text-foreground"><HugeiconsIcon icon={Delete02Icon} className="h-3.5 w-3.5" /></button>
                      </span>
                    </li>
                  ))}
                </ul>
              )}

              <div className="rounded-xl bg-muted/20 p-4 space-y-3">
                {activeKey !== null && !editing ? (
                  <>
                    <div className="flex items-center justify-between gap-3">
                      <p className="font-mono text-sm text-foreground break-all">{activeKey}</p>
                      <Button variant="outline" size="sm" onClick={() => setEditing(true)}>Edit</Button>
                    </div>
                    <pre className="max-h-80 overflow-auto rounded-lg bg-background p-3 text-xs whitespace-pre-wrap break-all">{value}</pre>
                  </>
                ) : (
                  <>
                    {activeKey === null && (
                      <Input value={newKey} onChange={(e) => setNewKey(e.target.value)} placeholder="key/name" aria-label="Key name" className="h-9 font-mono" />
                    )}
                    <Textarea value={value} onChange={(e) => setValue(e.target.value)} rows={8} aria-label="Value" className="font-mono text-sm" placeholder="Value" />
                    <div className="flex flex-wrap items-center gap-3">
                      <Input value={ttl} onChange={(e) => setTtl(e.target.value)} placeholder="Expires after (seconds, optional, 60 or more)" aria-label="Expiry in seconds" className="h-9 w-full sm:w-80" inputMode="numeric" />
                      <Button size="sm" onClick={save} disabled={busy}>{busy ? 'Saving' : 'Save'}</Button>
                      {editing && <Button variant="ghost" size="sm" onClick={() => setEditing(false)}>Cancel</Button>}
                    </div>
                  </>
                )}
              </div>
            </>
          )}
        </section>
      </div>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>New namespace</DialogTitle></DialogHeader>
          <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Name, for example sessions" aria-label="Namespace name" autoFocus />
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button onClick={createNamespace} disabled={busy || !title.trim()}>Create</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
