/**
 * DocumentTable — type-aware NoSQL document editor (Phase 2)
 *
 * Features:
 * - Inline cell editing (string/number/boolean)
 * - Inline row creation at table bottom
 * - Structured document edit dialog (key-value form, not JSON)
 * - Duplicate row action
 * - Type badges for objects/arrays/null
 * - Column sort (click header)
 * - Bulk row selection + delete
 * - Add column to schema
 * - Export JSON
 * - Show/hide columns
 */
import { HugeiconsIcon } from '@hugeicons/react';
import {
  ArrowDown01Icon as ArrowDown,
  ArrowLeft01Icon as ArrowLeft,
  ArrowUp01Icon as ArrowUp,
  ArrowUpDownIcon as ArrowUpDown,
  Cancel01Icon as X,
  Copy01Icon as Copy,
  DatabaseExportIcon as Export,
  Delete01Icon as Trash2,
  Download01Icon as Download,
  EyeClosedIcon,
  EyeIcon,
  FilterIcon as Filter,
  PlusSignIcon as Plus,
  RefreshIcon as RefreshCw,
  SaveIcon as Save,
  Search01Icon as Search,
  Settings01Icon as Settings,
} from '@hugeicons/core-free-icons';
import { useState, useEffect, useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { DropdownMenu, DropdownMenuContent, DropdownMenuCheckboxItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { toast } from 'sonner';
import { KoboyoIcon } from '@/components/illustrations/KoboyoIcons';
import { useAuthFetch } from '@/hooks/useAuthFetch';
import { useDialogs } from '@/components/dialogs/DialogsProvider';

interface DocumentTableProps { dbName: string; collection: string; }

function detectType(values: any[], key: string): 'string' | 'number' | 'boolean' | 'date' | 'object' | 'array' | 'null' {
  const nonNull = values.filter(v => v !== null && v !== undefined && v[key] !== null && v[key] !== undefined);
  if (nonNull.length === 0) return 'string';
  const sample = nonNull[0][key];
  if (typeof sample === 'boolean') return 'boolean';
  if (typeof sample === 'number') return 'number';
  if (Array.isArray(sample)) return 'array';
  if (typeof sample === 'object') return 'object';
  if (!isNaN(Date.parse(sample)) && String(sample).match(/^\d{4}/)) return 'date';
  return 'string';
}

function renderValue(val: any) {
  if (val === null || val === undefined) return <span className="text-muted-foreground/40 italic text-[10px]">null</span>;
  if (typeof val === 'boolean') return val
    ? <Badge variant="outline" className="bg-green-500/10 text-green-500 border-green-500/20 text-[10px] h-4 px-1">true</Badge>
    : <Badge variant="outline" className="bg-red-500/10 text-red-500 border-red-500/20 text-[10px] h-4 px-1">false</Badge>;
  if (typeof val === 'number') return <span className="tabular-nums">{val}</span>;
  if (Array.isArray(val)) return <Badge variant="outline" className="text-[9px] h-4">[{val.length}]</Badge>;
  if (typeof val === 'object') return <Badge variant="outline" className="text-[9px] h-4">{'{...}'}</Badge>;
  return <span className="truncate">{String(val)}</span>;
}

export default function DocumentTable({ dbName, collection }: DocumentTableProps) {
  const authFetch = useAuthFetch();
  const { confirm } = useDialogs();
  const navigate = useNavigate();
  const [documents, setDocuments] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterField, setFilterField] = useState('');
  const [filterValue, setFilterValue] = useState('');
  const [showNewRow, setShowNewRow] = useState(false);
  const [newRow, setNewRow] = useState<Record<string, string>>({});
  const [editDoc, setEditDoc] = useState<any>(null);
  const [editForm, setEditForm] = useState<Record<string, any>>({});
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const [editingCell, setEditingCell] = useState<{ row: number; col: string } | null>(null);
  const [editCellValue, setEditCellValue] = useState('');

  const [sortKey, setSortKey] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [showAddCol, setShowAddCol] = useState(false);
  const [newColName, setNewColName] = useState('');
  const [hiddenCols, setHiddenCols] = useState<Set<string>>(new Set());

  const loadDocs = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (searchQuery) params.set('q', searchQuery);
      if (filterField && filterValue) { params.set('filter_field', filterField); params.set('filter_value', filterValue); }
      const qs = params.toString() ? `?${params.toString()}` : '';
      const r = await authFetch(`/api/db/${dbName}/${collection}${qs}`);
      if (r.ok) { const d = await r.json(); setDocuments(d.documents || []); }
    } catch {}
    setLoading(false);
  }, [authFetch, dbName, collection, searchQuery, filterField, filterValue]);

  useEffect(() => { loadDocs(); }, [loadDocs]);

  const columns = useMemo(() => {
    if (documents.length === 0) return [];
    const keys = new Set<string>();
    documents.forEach(doc => Object.keys(doc).forEach(k => keys.add(k)));
    return [...keys].sort((a, b) => { if (a === '_id') return -1; if (b === '_id') return 1; return a.localeCompare(b); });
  }, [documents]);

  const colTypes = useMemo(() => {
    const map: Record<string, ReturnType<typeof detectType>> = {};
    columns.forEach(col => { map[col] = detectType(documents, col); });
    return map;
  }, [columns, documents]);

  const toggleSort = (col: string) => {
    if (sortKey === col) setSortDir(d => d === 'asc' ? 'desc' : 'asc');
    else { setSortKey(col); setSortDir('asc'); }
  };

  const sortedDocs = useMemo(() => {
    if (!sortKey) return documents;
    return [...documents].sort((a, b) => {
      const av = a[sortKey], bv = b[sortKey];
      if (av === undefined && bv === undefined) return 0;
      if (av === undefined) return sortDir === 'asc' ? 1 : -1;
      if (bv === undefined) return sortDir === 'asc' ? -1 : 1;
      if (typeof av === 'number' && typeof bv === 'number') return sortDir === 'asc' ? av - bv : bv - av;
      const as = String(av), bs = String(bv);
      return sortDir === 'asc' ? as.localeCompare(bs) : bs.localeCompare(as);
    });
  }, [documents, sortKey, sortDir]);

  const visibleColumns = useMemo(() => columns.filter(c => !hiddenCols.has(c)), [columns, hiddenCols]);

  const createDocument = async (doc: any) => {
    const r = await authFetch(`/api/db/${dbName}/${collection}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(doc),
    });
    if (r.ok) { toast.success('Row created'); loadDocs(); }
    else { const d = await r.json(); toast.error(d.error || 'Create failed'); }
  };

  const updateCell = async (docId: string, key: string, value: any) => {
    const r = await authFetch(`/api/db/${dbName}/${collection}/${docId}`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ [key]: value }),
    });
    if (r.ok) loadDocs();
  };

  const deleteRow = async (docId: string) => {
    await authFetch(`/api/db/${dbName}/${collection}/${docId}`, { method: 'DELETE' });
    toast.success('Row deleted'); setDeleteTarget(null); loadDocs();
  };

  const saveEditDoc = async () => {
    if (!editDoc?._id) return;
    const { _id, ...data } = editForm;
    const r = await authFetch(`/api/db/${dbName}/${collection}/${editDoc._id}`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (r.ok) { toast.success('Document saved'); setEditDoc(null); loadDocs(); }
  };

  const openEditDoc = (doc: any) => { setEditDoc(doc); setEditForm({ ...doc }); };
  const duplicateDoc = async (doc: any) => { const { _id, ...copy } = doc; await createDocument(copy); };

  const bulkDelete = async () => {
    if (!(await confirm({ title: `Delete ${selectedIds.size} rows?`, description: 'This cannot be undone.', confirmText: 'Delete', variant: 'danger' }))) return;
    let ok = 0;
    for (const id of selectedIds) {
      const r = await authFetch(`/api/db/${dbName}/${collection}/${id}`, { method: 'DELETE' });
      if (r.ok) ok++;
    }
    toast.success(`${ok} rows deleted`);
    setSelectedIds(new Set()); loadDocs();
  };

  const addColumn = async () => {
    if (!newColName.trim()) return;
    const r = await authFetch(`/api/db/${dbName}/${collection}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ [newColName.trim()]: null }),
    });
    if (r.ok) { toast.success(`Column "${newColName}" added`); loadDocs(); } else toast.error('Failed to add column');
  };

  const exportJSON = () => {
    const blob = new Blob([JSON.stringify(documents, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `${dbName}_${collection}.json`;
    a.click(); URL.revokeObjectURL(url);
    toast.success('Exported as JSON');
  };

  const commitCellEdit = () => {
    if (!editingCell) return;
    const doc = sortedDocs[editingCell.row];
    if (doc?._id) {
      const type = colTypes[editingCell.col];
      let val: any = editCellValue;
      if (type === 'number') val = Number(val);
      if (type === 'boolean') val = val === 'true' || val === true;
      updateCell(doc._id, editingCell.col, val);
    }
    setEditingCell(null);
  };

  const submitNewRow = async () => {
    const doc: Record<string, any> = {};
    columns.forEach(col => {
      if (col === '_id') return;
      const v = newRow[col]?.trim();
      if (v !== undefined && v !== '') {
        const type = colTypes[col];
        if (type === 'number') doc[col] = Number(v);
        else if (type === 'boolean') doc[col] = v === 'true' || v === '1';
        else doc[col] = v;
      }
    });
    if (Object.keys(doc).length > 0) {
      await createDocument(doc);
      setNewRow({}); setShowNewRow(false);
    }
  };

  const allSelected = sortedDocs.length > 0 && sortedDocs.every(d => d._id && selectedIds.has(d._id));

  return (
    <div className="flex flex-col h-[calc(100vh-4rem)] bg-background">
      {/* Toolbar */}
      <div className="flex items-center justify-between px-4 py-2 border-b border-border/30 bg-card/5 flex-shrink-0">
        <div className="flex items-center gap-3">
          <button onClick={() => navigate(`/database/${dbName}`)} className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground transition-colors">
            <HugeiconsIcon icon={ArrowLeft} className="h-3.5 w-3.5" />
          </button>
          <div>
            <span className="text-xs text-muted-foreground">{dbName} /</span>
            <span className="text-sm font-semibold ml-1">{collection}</span>
          </div>
          <span className="text-xs text-muted-foreground bg-muted/50 px-1.5 py-0.5 rounded">
            {documents.length} rows{selectedIds.size > 0 ? ` · ${selectedIds.size} selected` : ''}
          </span>
        </div>
        <div className="flex items-center gap-2">
          {selectedIds.size > 0 && (
            <div className="flex items-center gap-1 pr-2 border-r border-border/30">
              <Button variant="ghost" size="sm" className="h-6 text-[10px] text-destructive gap-1 px-2" onClick={bulkDelete}>
                <HugeiconsIcon icon={Trash2} className="h-3 w-3" /> Delete {selectedIds.size}
              </Button>
              <Button variant="ghost" size="sm" className="h-6 text-[10px] px-2" onClick={() => setSelectedIds(new Set())}>Clear</Button>
            </div>
          )}
          <div className="flex items-center gap-1">
            <HugeiconsIcon icon={Filter} className="h-3 w-3 text-muted-foreground" />
            <select value={filterField} onChange={e => setFilterField(e.target.value)} className="h-7 text-xs bg-transparent border rounded px-1">
              <option value="">Field...</option>
              {columns.filter(c => c !== '_id').map(col => <option key={col} value={col}>{col}</option>)}
            </select>
            {filterField && <Input placeholder="Value..." value={filterValue} onChange={e => setFilterValue(e.target.value)} className="h-7 w-24 text-xs" />}
            {filterField && <button onClick={() => { setFilterField(''); setFilterValue(''); }} className="text-muted-foreground hover:text-foreground"><HugeiconsIcon icon={X} className="h-3 w-3" /></button>}
          </div>
          <Button variant="ghost" size="sm" className="h-7 text-xs gap-1 px-2" onClick={() => setShowAddCol(true)}>
            <HugeiconsIcon icon={Plus} className="h-3 w-3" /> Col
          </Button>
          <Button variant="ghost" size="sm" className="h-7 text-xs gap-1 px-2" onClick={exportJSON}>
            <HugeiconsIcon icon={Export} className="h-3 w-3" /> JSON
          </Button>
          <div className="relative">
            <HugeiconsIcon icon={Search} className="absolute left-2 top-1/2 -translate-y-1/2 h-3 w-3 text-muted-foreground" />
            <Input placeholder="Search..." value={searchQuery} onChange={e => setSearchQuery(e.target.value)} className="h-7 w-36 pl-7 text-xs" />
          </div>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="sm" className="h-7 text-xs gap-1 px-2">
                <HugeiconsIcon icon={hiddenCols.size > 0 ? EyeClosedIcon : EyeIcon} className="h-3 w-3" /> Fields
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
              {columns.map(col => (
                <DropdownMenuCheckboxItem
                  key={col}
                  checked={!hiddenCols.has(col)}
                  onCheckedChange={(checked) => {
                    setHiddenCols(prev => {
                      const next = new Set(prev);
                      if (checked) next.delete(col); else next.add(col);
                      return next;
                    });
                  }}
                >
                  {col}
                </DropdownMenuCheckboxItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <Button variant="outline" size="sm" className="h-7 text-xs gap-1" onClick={() => setShowNewRow(prev => !prev)}>
            <HugeiconsIcon icon={Plus} className="h-3 w-3" /> {showNewRow ? 'Cancel' : 'Row'}
          </Button>
          <Button variant="ghost" size="sm" className="h-7 w-7 p-0" onClick={loadDocs}>
            <HugeiconsIcon icon={RefreshCw} className="h-3 w-3" />
          </Button>
        </div>
      </div>

      {/* Table */}
      <div className="flex-1 overflow-auto">
        {loading ? (
          <div className="flex items-center justify-center h-full text-sm text-muted-foreground">Loading...</div>
        ) : sortedDocs.length === 0 && !showNewRow ? (
          <div className="flex flex-col items-center justify-center h-full text-center">
            <KoboyoIcon name="empty-box" className="h-16 w-auto text-muted-foreground/25 mb-3" />
            <p className="text-sm text-muted-foreground mb-2">Empty table</p>
            <Button size="sm" onClick={() => setShowNewRow(true)} className="gap-1.5">
              <HugeiconsIcon icon={Plus} className="h-3.5 w-3.5" /> Add Row
            </Button>
          </div>
        ) : (
          <table className="w-full text-xs border-collapse">
            <thead className="sticky top-0 bg-card/90 backdrop-blur z-10">
              <tr>
                <th className="border-b border-border/30 w-10 text-center p-2">
                  <input
                    type="checkbox"
                    className="h-3.5 w-3.5"
                    checked={allSelected}
                    onChange={e => {
                      if (e.target.checked) setSelectedIds(new Set(sortedDocs.map(d => d._id).filter(Boolean)));
                      else setSelectedIds(new Set());
                    }}
                  />
                </th>
                {visibleColumns.map(col => (
                  <th
                    key={col}
                    className="text-left px-3 py-2 border-b border-border/30 font-medium text-muted-foreground whitespace-nowrap cursor-pointer select-none hover:bg-muted/20"
                    onClick={() => col !== '_id' && toggleSort(col)}
                  >
                    <span className="flex items-center gap-1">
                      {col}
                      {sortKey === col && (
                        <HugeiconsIcon icon={sortDir === 'asc' ? ArrowUp : ArrowDown} className="h-3 w-3 text-foreground/80" />
                      )}
                      {sortKey !== col && col !== '_id' && (
                        <HugeiconsIcon icon={ArrowUpDown} className="h-3 w-3 text-muted-foreground/30" />
                      )}
                      <Badge variant="secondary" className="ml-0.5 text-[7px] h-3 px-0.5">{colTypes[col]}</Badge>
                    </span>
                  </th>
                ))}
                <th className="w-20 border-b border-border/30 text-right pr-3 text-muted-foreground">Actions</th>
              </tr>
            </thead>
            <tbody>
              {sortedDocs.map((doc, rowIdx) => (
                <tr key={doc._id || rowIdx} className={`border-b border-border/10 hover:bg-muted/20 group ${selectedIds.has(doc._id) ? 'bg-accent/5' : ''}`}>
                  <td className="text-center p-2">
                    <input
                      type="checkbox"
                      className="h-3.5 w-3.5"
                      checked={doc._id ? selectedIds.has(doc._id) : false}
                      onChange={() => {
                        if (!doc._id) return;
                        setSelectedIds(prev => {
                          const next = new Set(prev);
                          if (next.has(doc._id)) next.delete(doc._id); else next.add(doc._id);
                          return next;
                        });
                      }}
                    />
                  </td>
                  {visibleColumns.map(col => {
                    const isEditing = editingCell?.row === rowIdx && editingCell?.col === col;
                    const val = doc[col];
                    const type = colTypes[col];
                    if (isEditing) {
                      return (
                        <td key={col} className="px-2 py-0.5">
                          {type === 'boolean' ? (
                            <select value={String(editCellValue)} onChange={e => setEditCellValue(e.target.value)} onBlur={commitCellEdit} className="h-6 text-xs border rounded px-1 w-full" autoFocus>
                              <option value="true">true</option>
                              <option value="false">false</option>
                            </select>
                          ) : (
                            <Input value={editCellValue} onChange={e => setEditCellValue(e.target.value)} onBlur={commitCellEdit}
                              onKeyDown={e => { if (e.key === 'Enter') commitCellEdit(); if (e.key === 'Escape') setEditingCell(null); }}
                              className="h-6 text-xs" autoFocus />
                          )}
                        </td>
                      );
                    }
                    return (
                      <td
                        key={col}
                        className={`px-3 py-1.5 max-w-[200px] truncate ${col !== '_id' && (type === 'string' || type === 'number' || type === 'boolean') ? 'cursor-text hover:bg-accent/5' : ''}`}
                        onClick={() => {
                          if (col === '_id') return;
                          if (type === 'object' || type === 'array') { openEditDoc(doc); return; }
                          setEditingCell({ row: rowIdx, col });
                          setEditCellValue(val !== null && val !== undefined ? String(val) : '');
                        }}
                      >
                        {renderValue(val)}
                      </td>
                    );
                  })}
                  <td className="px-2 text-right">
                    <div className="flex items-center justify-end gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                      <Button variant="ghost" size="sm" className="h-5 w-5 p-0" onClick={() => openEditDoc(doc)} title="Edit">
                        <HugeiconsIcon icon={Settings} className="h-3 w-3" />
                      </Button>
                      <Button variant="ghost" size="sm" className="h-5 w-5 p-0" onClick={() => duplicateDoc(doc)} title="Duplicate">
                        <HugeiconsIcon icon={Copy} className="h-3 w-3" />
                      </Button>
                      <Button variant="ghost" size="sm" className="h-5 w-5 p-0" onClick={() => setDeleteTarget(doc._id)} title="Delete">
                        <HugeiconsIcon icon={Trash2} className="h-3 w-3 text-destructive" />
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
              {showNewRow && (
                <tr className="border-b border-accent/20 bg-accent/5">
                  <td className="px-2 py-1.5 text-foreground/80 text-center">+</td>
                  {visibleColumns.map(col => (
                    <td key={col} className="px-2 py-0.5">
                      {col === '_id' ? (
                        <span className="text-muted-foreground/40 italic text-[10px]">auto</span>
                      ) : (
                        <Input
                          placeholder={col}
                          value={newRow[col] || ''}
                          onChange={e => setNewRow(prev => ({ ...prev, [col]: e.target.value }))}
                          onKeyDown={e => { if (e.key === 'Enter') submitNewRow(); if (e.key === 'Escape') { setShowNewRow(false); setNewRow({}); } }}
                          className="h-6 text-xs bg-background"
                          autoFocus={col === visibleColumns.find(c => c !== '_id')}
                        />
                      )}
                    </td>
                  ))}
                  <td className="px-2 text-right">
                    <Button size="sm" className="h-5 text-[10px] px-2" onClick={submitNewRow}>Add</Button>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        )}
      </div>

      {/* Edit Document Dialog */}
      <Dialog open={!!editDoc} onOpenChange={open => { if (!open) setEditDoc(null); }}>
        <DialogContent className="sm:max-w-lg max-h-[80vh] flex flex-col">
          <DialogHeader><DialogTitle>Edit Document</DialogTitle></DialogHeader>
          <div className="flex-1 overflow-auto space-y-3 py-2">
            {editDoc && Object.entries(editForm).filter(([k]) => k !== '_id').map(([key, val]) => {
              const type = colTypes[key] || 'string';
              return (
                <div key={key} className="space-y-1">
                  <div className="flex items-center gap-2">
                    <Label className="text-xs font-medium">{key}</Label>
                    <Badge variant="secondary" className="text-[8px] h-3 px-1">{type}</Badge>
                  </div>
                  {type === 'boolean' ? (
                    <select value={String(val ?? '')} onChange={e => setEditForm(prev => ({ ...prev, [key]: e.target.value === 'true' }))}
                      className="h-8 text-xs border rounded px-2 w-full bg-background">
                      <option value="true">true</option>
                      <option value="false">false</option>
                      <option value="">null</option>
                    </select>
                  ) : type === 'number' ? (
                    <Input type="number" value={val ?? ''}
                      onChange={e => setEditForm(prev => ({ ...prev, [key]: e.target.value === '' ? null : Number(e.target.value) }))}
                      className="h-8 text-xs" placeholder="null" />
                  ) : type === 'object' || type === 'array' ? (
                    <textarea
                      value={typeof val === 'object' ? JSON.stringify(val, null, 2) : String(val ?? '')}
                      onChange={e => {
                        try { setEditForm(prev => ({ ...prev, [key]: JSON.parse(e.target.value) })); }
                        catch { setEditForm(prev => ({ ...prev, [key]: e.target.value })); }
                      }}
                      className="w-full h-20 font-mono text-xs p-2 border rounded bg-muted/10 resize-y focus:outline-none focus:ring-1 focus:ring-accent"
                    />
                  ) : (
                    <Input value={val ?? ''} onChange={e => setEditForm(prev => ({ ...prev, [key]: e.target.value }))}
                      className="h-8 text-xs" placeholder="null" />
                  )}
                </div>
              );
            })}
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setEditDoc(null)}>Cancel</Button>
            <Button onClick={saveEditDoc} className="gap-1.5"><HugeiconsIcon icon={Save} className="h-3.5 w-3.5" /> Save</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Add Column Dialog */}
      <Dialog open={showAddCol} onOpenChange={setShowAddCol}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader><DialogTitle>Add Column</DialogTitle></DialogHeader>
          <div className="space-y-2 py-2">
            <Input
              placeholder="column_name"
              value={newColName}
              onChange={e => setNewColName(e.target.value.replace(/[^a-z0-9_-]/gi, '').toLowerCase())}
              onKeyDown={e => e.key === 'Enter' && (addColumn(), setShowAddCol(false))}
              autoFocus
            />
            <p className="text-xs text-muted-foreground">Lowercase, numbers, hyphens, underscores. Adds a null field to all documents.</p>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => { setShowAddCol(false); setNewColName(''); }}>Cancel</Button>
            <Button onClick={() => { addColumn(); setShowAddCol(false); }} disabled={!newColName.trim()}>Add</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation */}
      <Dialog open={!!deleteTarget} onOpenChange={open => { if (!open) setDeleteTarget(null); }}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader><DialogTitle>Delete Document</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">Delete this row? Cannot be undone.</p>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDeleteTarget(null)}>Cancel</Button>
            <Button variant="destructive" onClick={() => deleteTarget && deleteRow(deleteTarget)} className="gap-1.5">
              <HugeiconsIcon icon={Trash2} className="h-3.5 w-3.5" /> Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
