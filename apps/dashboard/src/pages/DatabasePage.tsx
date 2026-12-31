/**
 * DatabasePage — NoSQL Document Database
 *
 * 3-level routing:
 *   /database              → Home (list databases, stats, create)
 *   /database/:dbName      → Detail (settings, analytics, collections list)
 *   /database/:dbName/:col → Table editor (full-screen spreadsheet)
 */
import { HugeiconsIcon } from '@hugeicons/react';
import { AddCircleIcon as PlusCircle, ArrowLeft01Icon as ArrowLeft, ArrowRight02Icon as ChevronRight, BarChartHorizontalIcon as BarChart3, BracketsIcon as Braces, Cancel01Icon as X, Copy01Icon as Copy, Database01Icon as Database, Delete01Icon as Trash2, Download01Icon as Download, FilterIcon as Filter, MoreHorizontalIcon as MoreHorizontal, PlusSignIcon as Plus, RefreshIcon as RefreshCw, SaveIcon as Save, Search01Icon as Search, Settings01Icon as Settings, Table02Icon as Table2, Upload01Icon as Upload } from '@hugeicons/core-free-icons';
import { useState, useEffect, useCallback, useMemo } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useAuthFetch } from '@/hooks/useAuthFetch';
import { useDialogs } from '@/components/dialogs/DialogsProvider';
import { useDocumentTitle } from '@/hooks/useDocumentTitle';
import DocumentTable from '@/components/database/DocumentTable';
import { StatCard } from "@/components/StatCard";
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ScrollArea } from '@/components/ui/scroll-area';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import EmptyState from '@/components/EmptyState';
import { PageHeader, ResourceList, ResourceRow, InfoTile } from '@/components/services/ResourceList';
import { toast } from 'sonner';
import { ServiceHero } from '@/components/services/ServiceHero';

export default function DatabasePage() {
  const { dbName, collection } = useParams();
  const navigate = useNavigate();
  const authFetch = useAuthFetch();

  if (collection && dbName) return <TableEditor dbName={dbName} collection={collection} />;
  if (dbName) return <DatabaseDetail dbName={dbName} />;
  return <DatabaseHome />;
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// LEVEL 1: Database Home
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
function DatabaseHome() {
  useDocumentTitle('Database');
  const authFetch = useAuthFetch();
  const { confirm } = useDialogs();
  const navigate = useNavigate();
  const [databases, setDatabases] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [newDbName, setNewDbName] = useState('');
  const [collections, setCollections] = useState<Record<string, string[]>>({});

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await authFetch('/api/db');
      if (r.ok) {
        const d = await r.json();
        const dbs = d.databases || [];
        setDatabases(dbs);
        // Load collection counts
        const colMap: Record<string, string[]> = {};
        await Promise.all(dbs.map(async (db: string) => {
          const cr = await authFetch(`/api/db/${db}`);
          if (cr.ok) { const cd = await cr.json(); colMap[db] = cd.collections || []; }
        }));
        setCollections(colMap);
      }
    } catch {}
    setLoading(false);
  }, [authFetch]);

  useEffect(() => { load(); }, [load]);

  const handleCreate = async () => {
    if (!newDbName.trim()) return;
    // Creating a DB = creating the first collection in it
    const r = await authFetch(`/api/db/${newDbName.trim()}/default`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ _init: true }),
    });
    if (r.ok) {
      toast.success(`Database "${newDbName}" created`);
      setShowCreate(false);
      setNewDbName('');
      load();
    } else {
      toast.error('Failed to create database');
    }
  };

  const totalCollections = Object.values(collections).flat().length;

  const handleDeleteDb = async (db: string) => {
    if (!(await confirm({ title: `Delete database "${db}"?`, description: 'This deletes ALL its tables and documents. This cannot be undone.', confirmText: 'Delete', variant: 'danger' }))) return;
    const r = await authFetch(`/api/db/${db}`, { method: 'DELETE' });
    if (r.ok) { toast.success(`Database "${db}" deleted`); load(); }
    else toast.error('Failed to delete database');
  };

  return (
    <div className="p-6 max-w-5xl mx-auto space-y-6 pb-20">
      {/* Header */}
      <ServiceHero art="database" title="Database" />
      <PageHeader
        title="Database"
        subtitle="Document database for your apps: collections of JSON documents, read and written from your functions"
        actions={
          <Button onClick={() => setShowCreate(true)} className="gap-1.5">
            <HugeiconsIcon icon={Plus} className="h-4 w-4"  /> New database
          </Button>
        }
      />

      {/* Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard icon={Database} label="Databases" value={databases.length} color="text-foreground/80" />
        <StatCard icon={Table2} label="Tables" value={totalCollections} color="text-blue-500" />
        <StatCard icon={BarChart3} label="Operations" value="—" sub="this month" color="text-green-500" />
        <StatCard icon={Save} label="Storage" value="—" sub="Across all databases" color="text-sky-500" />
      </div>

      {/* Database List */}
      {loading ? (
        <div className="space-y-3">
          {[1,2,3].map(i => <div key={i} className="h-16 rounded-xl bg-muted/30 animate-pulse" />)}
        </div>
      ) : databases.length === 0 ? (
        <EmptyState
          icon={Braces}
          title="No databases yet"
          description="Create your first database to start storing documents. Access via Functions bindings or the REST API."
          actionLabel="Create Database"
          onAction={() => setShowCreate(true)}
        />
      ) : (
        <ResourceList>
          {databases.map(db => (
            <ResourceRow
              key={db}
              icon={Database}
              title={db}
              meta={`${(collections[db] || []).length} tables`}
              onOpen={() => navigate(`/database/${db}`)}
              actions={
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button className="h-8 w-8 inline-flex items-center justify-center rounded-md text-muted-foreground hover:bg-muted/60 hover:text-foreground data-[state=open]:bg-muted/60 opacity-0 group-hover:opacity-100">
                      <HugeiconsIcon icon={MoreHorizontal} className="h-4 w-4" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-44">
                    <DropdownMenuItem onClick={() => navigate(`/database/${db}`)}><HugeiconsIcon icon={ChevronRight} className="h-3 w-3 mr-2" /> Open</DropdownMenuItem>
                    <DropdownMenuItem onClick={() => handleDeleteDb(db)} className="text-destructive"><HugeiconsIcon icon={Trash2} className="h-3 w-3 mr-2" /> Delete database</DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              }
            />
          ))}
        </ResourceList>
      )}

      {/* Create Dialog */}
      <Dialog open={showCreate} onOpenChange={setShowCreate}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Create Database</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <Input
              placeholder="my-database"
              value={newDbName}
              onChange={e => setNewDbName(e.target.value.replace(/[^a-z0-9_-]/gi, '').toLowerCase())}
              onKeyDown={e => e.key === 'Enter' && handleCreate()}
              autoFocus
            />
            <p className="text-xs text-muted-foreground">Lowercase, no spaces. A default table will be created automatically.</p>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setShowCreate(false)}>Cancel</Button>
            <Button onClick={handleCreate} disabled={!newDbName.trim()}>Create</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// LEVEL 2: Database Detail
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
function DatabaseDetail({ dbName }: { dbName: string }) {
  useDocumentTitle(`${dbName} — Database`);
  const authFetch = useAuthFetch();
  const { confirm } = useDialogs();
  const navigate = useNavigate();
  const [collections, setCollections] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [newColName, setNewColName] = useState('');
  const [showSql, setShowSql] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await authFetch(`/api/db/${dbName}`);
      if (r.ok) { const d = await r.json(); setCollections(d.collections || []); }
    } catch {}
    setLoading(false);
  }, [authFetch, dbName]);

  useEffect(() => { load(); }, [load]);

  const handleCreateTable = async () => {
    if (!newColName.trim()) return;
    const r = await authFetch(`/api/db/${dbName}/${newColName.trim()}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ _init: true }),
    });
    if (r.ok) { toast.success(`Table "${newColName}" created`); setShowCreate(false); setNewColName(''); load(); }
    else toast.error('Failed to create table');
  };

  const handleDelete = async (col: string) => {
    if (!(await confirm({ title: `Delete table "${col}"?`, description: 'This cannot be undone.', confirmText: 'Delete', variant: 'danger' }))) return;
    const r = await authFetch(`/api/db/${dbName}/${col}`, { method: 'DELETE' });
    if (r.ok) { toast.success('Deleted'); load(); }
  };

  return (
    <div className="p-6 max-w-5xl mx-auto space-y-6 pb-20">
      {/* Breadcrumb */}
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <button onClick={() => navigate('/database')} className="hover:text-foreground transition-colors flex items-center gap-1">
          <HugeiconsIcon icon={ArrowLeft} className="h-3.5 w-3.5"  /> Databases
        </button>
        <HugeiconsIcon icon={ChevronRight} className="h-3 w-3"  />
        <span className="text-foreground font-medium">{dbName}</span>
      </div>

      {/* Header */}
      <PageHeader
        title={dbName}
        subtitle={`${collections.length} tables`}
        actions={
          <>
            <Button variant="outline" size="sm" className="gap-1.5" onClick={load}>
              <HugeiconsIcon icon={RefreshCw} className="h-3.5 w-3.5"  /> Refresh
            </Button>
            <Button size="sm" onClick={() => setShowCreate(true)} className="gap-1.5">
              <HugeiconsIcon icon={Plus} className="h-3.5 w-3.5"  /> New table
            </Button>
          </>
        }
      />

      <SqlQueryPanel dbName={dbName} onSchemaChanged={load} />

      {/* Info Cards */}
      <div className="grid grid-cols-3 gap-3">
        <InfoTile label="Tables" value={collections.length} />
        <InfoTile label="Access" value="Bindings + REST" />
        <InfoTile label="Region" value="Global" />
      </div>

      {/* Tables List */}
      {loading ? (
        <div className="space-y-2">{[1,2,3].map(i => <div key={i} className="h-14 rounded-lg bg-muted/30 animate-pulse" />)}</div>
      ) : collections.length === 0 ? (
        <EmptyState
          icon={Table2}
          title="No tables yet"
          description="Create your first table to start storing documents in this database."
          actionLabel="Create Table"
          onAction={() => setShowCreate(true)}
        />
      ) : (
        <ResourceList>
          {collections.map(col => (
            <ResourceRow
              key={col}
              icon={Table2}
              iconClass="text-muted-foreground"
              title={col}
              onOpen={() => navigate(`/database/${dbName}/${col}`)}
              actions={
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button className="h-8 w-8 inline-flex items-center justify-center rounded-md text-muted-foreground hover:bg-muted/60 hover:text-foreground data-[state=open]:bg-muted/60 opacity-0 group-hover:opacity-100">
                      <HugeiconsIcon icon={MoreHorizontal} className="h-4 w-4" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-44">
                    <DropdownMenuItem onClick={() => navigate(`/database/${dbName}/${col}`)}><HugeiconsIcon icon={Table2} className="h-3 w-3 mr-2" /> Open</DropdownMenuItem>
                    <DropdownMenuItem onClick={() => handleDelete(col)} className="text-destructive"><HugeiconsIcon icon={Trash2} className="h-3 w-3 mr-2"  /> Delete</DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              }
            />
          ))}
        </ResourceList>
      )}

      {/* Create Dialog */}
      <Dialog open={showCreate} onOpenChange={setShowCreate}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>Create Table</DialogTitle></DialogHeader>
          <Input
            placeholder="users"
            value={newColName}
            onChange={e => setNewColName(e.target.value.replace(/[^a-z0-9_-]/gi, '').toLowerCase())}
            onKeyDown={e => e.key === 'Enter' && handleCreateTable()}
            autoFocus
          />
          <DialogFooter>
            <Button variant="ghost" onClick={() => setShowCreate(false)}>Cancel</Button>
            <Button onClick={handleCreateTable} disabled={!newColName.trim()}>Create</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// SQL Query Panel — SQLite dialect over the NoSQL store (schema + queries)
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
function SqlQueryPanel({ dbName, onSchemaChanged }: { dbName: string; onSchemaChanged: () => void }) {
  const authFetch = useAuthFetch();
  const [sql, setSql] = useState(`-- SQLite over your GenofX database\nCREATE TABLE IF NOT EXISTS demo (id INTEGER PRIMARY KEY, name TEXT NOT NULL);\n\nSELECT * FROM demo;`);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<string[]>([]);

  const run = async () => {
    if (!sql.trim()) return;
    setRunning(true); setError(null); setResult(null);
    try {
      const r = await authFetch(`/api/db/${dbName}/sql`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sql }),
      });
      const d = await r.json().catch(() => ({}));
      if (r.ok) {
        setResult(d);
        setHistory(h => [sql, ...h.filter(x => x !== sql)].slice(0, 8));
        if ((d.statements || []).some((s: any) => ['createTable','dropTable','alterAddColumn','alterDropColumn','alterRenameColumn','alterRenameTable','createIndex','dropIndex'].includes(s.type))) onSchemaChanged();
      } else setError(d.error || 'Query failed');
    } catch (e: any) { setError(e.message); }
    setRunning(false);
  };

  const rows: any[] = (result?.results || []).slice(0, 100);
  const cols: string[] = rows.length ? Object.keys(rows[0]) : [];

  return (
    <Card className="border-border/40">
      <CardHeader className="pb-2 border-b border-border/40">
        <CardTitle className="text-sm flex items-center gap-2">
          <HugeiconsIcon icon={Braces} className="h-4 w-4 text-foreground/80"  /> SQL console
          <span className="text-[10px] font-normal text-muted-foreground">SQLite dialect — CREATE TABLE, SELECT, INSERT, UPDATE, ALTER…</span>
        </CardTitle>
      </CardHeader>
      <CardContent className="pt-4 space-y-3">
        <textarea
          value={sql}
          onChange={e => setSql(e.target.value)}
          onKeyDown={e => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); run(); } }}
          spellCheck={false}
          className="w-full h-36 font-mono text-xs bg-muted/40 rounded-lg p-3 border border-border/50 outline-none focus:border-accent/40 resize-y"
          placeholder="SELECT * FROM users WHERE age > 18 ORDER BY name LIMIT 10"
        />
        <div className="flex items-center gap-2">
          <Button size="sm" onClick={run} disabled={running || !sql.trim()} className="gap-1.5">
            {running ? <HugeiconsIcon icon={RefreshCw} className="h-3.5 w-3.5 animate-spin"  /> : <HugeiconsIcon icon={Filter} className="h-3.5 w-3.5"  />}
            Run (⌘↵)
          </Button>
          {result && !error && (
            <span className="text-[10px] text-muted-foreground">
              {result.statements?.length || 0} statement{(result.statements?.length || 0) === 1 ? '' : 's'} · {result.rows ?? result.changes ?? 0} {result.results ? 'rows' : 'changes'} · {result.durationMs ?? 0}ms
            </span>
          )}
          {history.length > 0 && (
            <div className="ml-auto flex items-center gap-1">
              {history.map((h, i) => (
                <button key={i} title={h} onClick={() => setSql(h)} className="text-[9px] px-1.5 py-0.5 rounded bg-muted/50 text-muted-foreground hover:bg-muted">{i + 1}</button>
              ))}
            </div>
          )}
        </div>
        {error && (
          <div className="text-xs text-destructive bg-destructive/10 border border-destructive/30 rounded-lg p-2 font-mono">{error}</div>
        )}
        {rows.length > 0 && (
          <ScrollArea className="h-64 rounded-lg border border-border/40">
            <table className="w-full text-xs">
              <thead className="bg-muted/50 sticky top-0">
                <tr>{cols.map(c => <th key={c} className="text-left px-3 py-2 font-semibold text-muted-foreground">{c}</th>)}</tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i} className="border-t border-border/30 hover:bg-muted/20">
                    {cols.map(c => <td key={c} className="px-3 py-1.5 font-mono whitespace-pre-wrap max-w-[240px] truncate">{r[c] === null ? <span className="text-muted-foreground/50 italic">NULL</span> : String(r[c])}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollArea>
        )}
        {result && !error && result.results && rows.length === 0 && (
          <p className="text-xs text-muted-foreground">0 rows.</p>
        )}
        {result?.statements && (
          <div className="text-[10px] text-muted-foreground/70 font-mono">
            {(result.statements || []).map((s: any, i: number) => (
              <span key={i}>{s.type}{'✓ '}{s.ok ? 'ok' : ''}{s.changes ? ` (${s.changes} changes)` : ''}{s.skipped ? ' (skipped)' : ''} </span>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// LEVEL 3: Table Editor (delegates to DocumentTable component)
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
function TableEditor({ dbName, collection }: { dbName: string; collection: string }) {
  return <DocumentTable dbName={dbName} collection={collection} />;
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Shared Components
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
