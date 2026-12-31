/**
 * FileManager — macOS Finder-inspired cloud file manager
 *
 * Design principles (from Apple HIG + Finder):
 * - Two-pane: narrow sidebar (Favorites + storage meter) + main content area
 * - Three views: List (default), Grid, Column (coming)
 * - Sortable list columns: Name, Size, Modified
 * - Frosted glass sidebar, slightly darker than main surface
 * - Dark surface hierarchy via CSS variables (card → popover)
 * - Drag-and-drop: full-surface drop zone with ring overlay
 * - Status bar at bottom: item count + storage
 * - Per-item context menu via ⋯ button
 * - Breadcrumb navigation, folders always sort before files
 *
 * API: /api/drive/* (user-scoped, JWT auth, no workspace header needed)
 */

import { HugeiconsIcon } from '@hugeicons/react';
import { GridFour as Grid } from "phosphor-react";
import { Archive01Icon as FileArchive, ArrowDown01Icon as ChevronDown, ArrowRight02Icon as ChevronRight, ArrowUp01Icon as ChevronUp, Cancel01Icon as X, Clock01Icon as Clock, Delete01Icon as Trash2, Download01Icon as Download, File01Icon as File, File01Icon as FileText, FileAudioIcon as FileAudio, FileCodeIcon as FileCode2, FileImageIcon as FileImage, FileVideoIcon as FileVideo, Folder01Icon as Folder, Folder02Icon as FolderOpen, FolderAddIcon as FolderPlus, HardDriveIcon as HardDrive, Home01Icon as Home, InformationCircleIcon as Info, ListViewIcon as List, Loading03Icon as Loader2, MoreHorizontalIcon as MoreHorizontal, RefreshIcon as RefreshCw, Search01Icon as Search, StarIcon as Star, Tag01Icon as Tag, Upload01Icon as Upload } from '@hugeicons/core-free-icons';
import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { useAuthFetch } from '@/hooks/useAuthFetch';
import { useDialogs } from '@/components/dialogs/DialogsProvider';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuTrigger, DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';

// ── Types ──────────────────────────────────────────────────────────────────────
interface FileItem {
  name: string; path: string; type: 'file' | 'folder';
  size: number; modified: string | null; contentType?: string;
}
type SortKey = 'name' | 'size' | 'modified';
type SortDir = 'asc' | 'desc';
type ViewMode = 'list' | 'grid';

// ── Utilities ──────────────────────────────────────────────────────────────────
const fmtBytes = (b: number) => {
  if (!b) return '—';
  if (b < 1024) return `${b} B`;
  if (b < 1024 ** 2) return `${(b / 1024).toFixed(1)} KB`;
  if (b < 1024 ** 3) return `${(b / 1024 ** 2).toFixed(1)} MB`;
  return `${(b / 1024 ** 3).toFixed(2)} GB`;
};
const fmtDate = (s: string | null) =>
  s ? new Date(s).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '—';
const ext = (name: string) => name.split('.').pop()?.toLowerCase() ?? '';

// ── File icon resolver ─────────────────────────────────────────────────────────
function ItemIcon({ item, size = 16 }: { item: FileItem; size?: number }) {
  if (item.type === 'folder') return <HugeiconsIcon icon={Folder} size={size} className="text-amber-400 flex-shrink-0"  />;
  const e = ext(item.name);
  if (['jpg','jpeg','png','gif','svg','webp','avif','ico'].includes(e))
    return <HugeiconsIcon icon={FileImage} size={size} className="text-pink-400 flex-shrink-0"  />;
  if (['mp4','webm','mov','avi','mkv'].includes(e))
    return <HugeiconsIcon icon={FileVideo} size={size} className="text-violet-400 flex-shrink-0"  />;
  if (['mp3','wav','ogg','flac','aac'].includes(e))
    return <HugeiconsIcon icon={FileAudio} size={size} className="text-emerald-400 flex-shrink-0"  />;
  if (['js','ts','jsx','tsx','py','go','rs','java','cpp','c','html','css','json','yaml','toml','sh'].includes(e))
    return <HugeiconsIcon icon={FileCode2} size={size} className="text-sky-400 flex-shrink-0" />;
  if (['zip','tar','gz','bz2','rar','7z'].includes(e))
    return <HugeiconsIcon icon={FileArchive} size={size} className="text-orange-400 flex-shrink-0" />;
  if (['txt','md','pdf','doc','docx','xls','xlsx','ppt'].includes(e))
    return <HugeiconsIcon icon={FileText} size={size} className="text-slate-400 flex-shrink-0"  />;
  return <HugeiconsIcon icon={File} size={size} className="text-muted-foreground flex-shrink-0"  />;
}

// ── Large icon for grid view ───────────────────────────────────────────────────
function GridIcon({ item }: { item: FileItem }) {
  const e = ext(item.name);
  const isImg = ['jpg','jpeg','png','gif','webp'].includes(e);
  if (item.type === 'folder') return (
    <div className="w-14 h-14 flex items-center justify-center">
      <HugeiconsIcon icon={Folder} size={52} className="text-amber-400" strokeWidth={1.2}  />
    </div>
  );
  if (isImg) return (
    <div className="w-14 h-14 rounded-lg overflow-hidden bg-muted/30 flex items-center justify-center">
      <HugeiconsIcon icon={FileImage} size={40} className="text-pink-400" strokeWidth={1.2}  />
    </div>
  );
  return <ItemIcon item={item} size={44} />;
}

// ── Sidebar quick-access items ─────────────────────────────────────────────────
const SIDEBAR_FAVS = [
  { label: 'Home', path: '/', icon: Home },
  { label: 'Recents', path: '/__recents__', icon: Clock },
  { label: 'Documents', path: '/documents', icon: FileText },
  { label: 'Media', path: '/media', icon: FileImage },
];

// ── Context menu per item ──────────────────────────────────────────────────────
function ItemMenu({ item, onDownload, onDelete }: {
  item: FileItem;
  onDownload: (i: FileItem) => void;
  onDelete: (i: FileItem) => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          className="h-8 w-8 inline-flex items-center justify-center rounded-md text-muted-foreground hover:bg-muted/60 hover:text-foreground data-[state=open]:bg-muted/60 opacity-0 group-hover/row:opacity-100 focus:opacity-100 transition-all flex-shrink-0"
          onClick={e => e.stopPropagation()}
        >
          <HugeiconsIcon icon={MoreHorizontal} className="h-4 w-4" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-44 text-xs">
        {item.type === 'file' && (
          <DropdownMenuItem onClick={() => onDownload(item)} className="gap-2">
            <HugeiconsIcon icon={Download} size={12}  /> Download
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onClick={() => onDelete(item)}
          className="gap-2 text-destructive focus:text-destructive"
        >
          <HugeiconsIcon icon={Trash2} size={12}  /> Delete
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// ── Sort header button ─────────────────────────────────────────────────────────
function SortHeader({ label, sortKey, current, dir, onSort }: {
  label: string; sortKey: SortKey; current: SortKey; dir: SortDir;
  onSort: (k: SortKey) => void;
}) {
  const active = current === sortKey;
  return (
    <button
      className={cn('flex items-center gap-1 text-[11px] font-semibold uppercase  transition-colors select-none',
        active ? 'text-foreground' : 'text-muted-foreground hover:text-foreground/70')}
      onClick={() => onSort(sortKey)}
    >
      {label}
      {active && (dir === 'asc' ? <HugeiconsIcon icon={ChevronUp} size={10}  /> : <HugeiconsIcon icon={ChevronDown} size={10}  />)}
    </button>
  );
}

// ── Main component ─────────────────────────────────────────────────────────────
export function FileManager() {
  const authFetch = useAuthFetch();
  const { confirm } = useDialogs();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [items, setItems] = useState<FileItem[]>([]);
  const [path, setPath] = useState('/');
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [view, setView] = useState<ViewMode>('list');
  const [query, setQuery] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('name');
  const [sortDir, setSortDir] = useState<SortDir>('asc');
  const [storageUsed, setStorageUsed] = useState(0);
  const [storageLimit, setStorageLimit] = useState(1 * 1024 ** 3);
  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [selected, setSelected] = useState<string | null>(null);

  // Breadcrumbs from path
  const crumbs = useMemo(() => {
    const parts = path.split('/').filter(Boolean);
    return [
      { label: 'Home', path: '/' },
      ...parts.map((p, i) => ({ label: p, path: '/' + parts.slice(0, i + 1).join('/') })),
    ];
  }, [path]);

  // Load files
  const load = useCallback(async (p = path) => {
    if (p === '/__recents__') { setLoading(false); return; }
    setLoading(true);
    setSelected(null);
    try {
      const r = await authFetch(`/api/drive/list?path=${encodeURIComponent(p)}`);
      if (r.ok) setItems((await r.json()).items ?? []);
      else if (r.status !== 401) toast.error('Failed to load files');
    } catch { /* network err */ }
    finally { setLoading(false); }
  }, [path, authFetch]);

  const loadUsage = useCallback(async () => {
    try {
      const r = await authFetch('/api/drive/usage');
      if (r.ok) {
        const d = await r.json();
        setStorageUsed(d.used ?? 0);
        if (d.limit) setStorageLimit(d.limit);
      }
    } catch { /* silent */ }
  }, [authFetch]);

  useEffect(() => { load(path); loadUsage(); }, [path]);

  // Navigate
  const nav = (p: string) => { setQuery(''); setPath(p); };

  // Sort toggle
  const handleSort = (k: SortKey) => {
    if (sortKey === k) setSortDir(d => d === 'asc' ? 'desc' : 'asc');
    else { setSortKey(k); setSortDir('asc'); }
  };

  // Filtered + sorted items
  const displayed = useMemo(() => {
    let list = items;
    if (query) list = list.filter(i => i.name.toLowerCase().includes(query.toLowerCase()));
    return [...list].sort((a, b) => {
      // Folders always first
      if (a.type !== b.type) return a.type === 'folder' ? -1 : 1;
      let cmp = 0;
      if (sortKey === 'name') cmp = a.name.localeCompare(b.name);
      else if (sortKey === 'size') cmp = (a.size ?? 0) - (b.size ?? 0);
      else if (sortKey === 'modified') cmp = (a.modified ?? '').localeCompare(b.modified ?? '');
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [items, query, sortKey, sortDir]);

  const storePct = Math.min(100, (storageUsed / storageLimit) * 100);

  // ── Upload ────────────────────────────────────────────────────────────────
  const uploadFiles = async (files: FileList) => {
    setUploading(true);
    let ok = 0, fail = 0;
    const token = localStorage.getItem('genofx:token') ?? '';
    const base = (import.meta.env.VITE_API_BASE ?? 'https://api.genofx.com') as string;
    for (const f of Array.from(files)) {
      const fd = new FormData();
      fd.append('file', f);
      fd.append('path', path);
      try {
        const r = await fetch(`${base}/api/drive/upload`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
          body: fd,
        });
        r.ok ? ok++ : fail++;
      } catch { fail++; }
    }
    setUploading(false);
    if (ok)   toast.success(`Uploaded ${ok} file${ok > 1 ? 's' : ''}`);
    if (fail) toast.error(`${fail} upload${fail > 1 ? 's' : ''} failed`);
    if (ok)   { load(path); loadUsage(); }
  };

  const handleFileInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files?.length) uploadFiles(e.target.files);
    e.target.value = '';
  };

  // ── DnD ──────────────────────────────────────────────────────────────────
  const onDragOver  = (e: React.DragEvent) => { e.preventDefault(); setDragging(true); };
  const onDragLeave = (e: React.DragEvent) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragging(false); };
  const onDrop      = (e: React.DragEvent) => {
    e.preventDefault(); setDragging(false);
    if (e.dataTransfer.files.length) uploadFiles(e.dataTransfer.files);
  };

  // ── Actions ───────────────────────────────────────────────────────────────
  const handleDelete = async (item: FileItem) => {
    if (!(await confirm({ title: `Delete "${item.name}"?`, description: 'This cannot be undone.', confirmText: 'Delete', variant: 'danger' }))) return;
    const r = await authFetch('/api/drive/delete', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: item.path }),
    });
    if (r.ok) { toast.success(`Deleted "${item.name}"`); load(path); loadUsage(); }
    else toast.error('Delete failed');
  };

  const handleDownload = async (item: FileItem) => {
    const r = await authFetch(`/api/drive/download?path=${encodeURIComponent(item.path)}`);
    if (r.ok) {
      const { url } = await r.json();
      Object.assign(document.createElement('a'), { href: url, download: item.name, target: '_blank' }).click();
    } else toast.error('Could not get download link');
  };

  const handleCreateFolder = async () => {
    if (!newFolderName.trim()) return;
    const r = await authFetch('/api/drive/mkdir', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: newFolderName.trim(), path }),
    });
    if (r.ok) {
      toast.success(`Folder "${newFolderName}" created`);
      setNewFolderOpen(false); setNewFolderName(''); load(path);
    } else toast.error('Failed to create folder');
  };

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <div
      className={cn(
        'flex h-full w-full overflow-hidden rounded-none bg-background transition-all',
        dragging && 'ring-2 ring-inset ring-accent/60 bg-accent/5'
      )}
      onDragOver={onDragOver} onDragLeave={onDragLeave} onDrop={onDrop}
    >
      <input ref={fileInputRef} type="file" multiple className="hidden" onChange={handleFileInput} />

      {/* Drop overlay */}
      {dragging && (
        <div className="absolute inset-0 z-50 flex flex-col items-center justify-center pointer-events-none gap-3">
          <div className="rounded-2xl bg-accent/20 border-2 border-dashed border-accent p-10 flex flex-col items-center gap-2">
            <HugeiconsIcon icon={Upload} className="h-10 w-10 text-foreground/80"  />
            <p className="text-foreground/80 font-semibold text-sm">Drop files to upload</p>
          </div>
        </div>
      )}

      {/* ── Sidebar ──────────────────────────────────────────────────────── */}
      <aside className="w-48 flex-shrink-0 flex flex-col border-r border-border/30 bg-sidebar-background/80 backdrop-blur-sm">
        <div className="px-3 pt-4 pb-2">
          <p className="text-[10px] font-semibold uppercase  text-muted-foreground/50 px-1 mb-1">Favorites</p>
          {SIDEBAR_FAVS.map(fav => {
            const Icon = fav.icon;
            const active = path === fav.path;
            return (
              <button
                key={fav.path}
                onClick={() => nav(fav.path)}
                className={cn(
                  'w-full flex items-center gap-2.5 px-2 py-1.5 rounded-lg text-[13px] font-medium transition-colors text-left',
                  active
                    ? 'bg-accent/15 text-foreground/80'
                    : 'text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-foreground'
                )}
              >
                <HugeiconsIcon icon={Icon} size={14} className="flex-shrink-0" />
                {fav.label}
              </button>
            );
          })}
        </div>

        {/* Storage meter at bottom of sidebar */}
        <div className="mt-auto px-3 pb-4">
          <div className="rounded-xl bg-sidebar-accent/50 border border-border/20 p-3 space-y-2">
            <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
              <HugeiconsIcon icon={HardDrive} size={12}  />
              <span>Storage</span>
            </div>
            <Progress value={storePct} className="h-1.5" />
            <div className="flex justify-between text-[10px] text-muted-foreground/60">
              <span>{fmtBytes(storageUsed)}</span>
              <span>{fmtBytes(storageLimit)}</span>
            </div>
            {storePct >= 90 && (
              <p className="text-[10px] text-amber-500">Nearly full</p>
            )}
          </div>
        </div>
      </aside>

      {/* ── Main pane ────────────────────────────────────────────────────── */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">

        {/* Toolbar */}
        <div className="flex items-center gap-2 px-4 h-11 border-b border-border/30 bg-background/90 backdrop-blur-sm flex-shrink-0">
          {/* Breadcrumb */}
          <nav className="flex items-center gap-0.5 text-[13px] flex-1 min-w-0 overflow-hidden">
            {crumbs.map((c, i) => (
              <span key={c.path} className="flex items-center gap-0.5 min-w-0">
                {i > 0 && <HugeiconsIcon icon={ChevronRight} size={12} className="text-muted-foreground/40 flex-shrink-0"  />}
                <button
                  onClick={() => nav(c.path)}
                  className={cn(
                    'truncate max-w-[100px] transition-colors px-1 py-0.5 rounded',
                    i === crumbs.length - 1
                      ? 'text-foreground font-medium'
                      : 'text-muted-foreground hover:text-foreground hover:bg-muted/40'
                  )}
                >
                  {i === 0 ? <HugeiconsIcon icon={Home} size={13}  /> : c.label}
                </button>
              </span>
            ))}
          </nav>

          {/* Search */}
          <div className="relative w-40 flex-shrink-0">
            <HugeiconsIcon icon={Search} size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground"  />
            <Input
              value={query} onChange={e => setQuery(e.target.value)}
              placeholder="Search…"
              className="h-7 pl-7 text-xs bg-muted/30 border-border/30"
            />
            {query && (
              <button onClick={() => setQuery('')} className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground">
                <HugeiconsIcon icon={X} size={11}  />
              </button>
            )}
          </div>

          {/* View + Actions */}
          <div className="flex items-center gap-1 flex-shrink-0">
            <button
              onClick={() => setView(v => v === 'list' ? 'grid' : 'list')}
              className="h-7 w-7 flex items-center justify-center rounded hover:bg-muted/50 text-muted-foreground hover:text-foreground transition-colors"
              title={view === 'list' ? 'Grid view' : 'List view'}
            >
              {view === 'list' ? <Grid size={14} /> : <HugeiconsIcon icon={List} size={14}  />}
            </button>
            <button
              onClick={() => load(path)}
              className="h-7 w-7 flex items-center justify-center rounded hover:bg-muted/50 text-muted-foreground hover:text-foreground transition-colors"
              title="Refresh"
            >
              <HugeiconsIcon icon={RefreshCw} size={14} className={loading ? 'animate-spin' : ''}  />
            </button>
            <button
              onClick={() => setNewFolderOpen(true)}
              className="h-7 w-7 flex items-center justify-center rounded hover:bg-muted/50 text-muted-foreground hover:text-foreground transition-colors"
              title="New folder"
            >
              <HugeiconsIcon icon={FolderPlus} size={14}  />
            </button>
            <Button
              size="sm"
              className="h-7 gap-1.5 text-xs px-2.5"
              onClick={() => fileInputRef.current?.click()}
              disabled={uploading}
            >
              {uploading ? <HugeiconsIcon icon={Loader2} size={12} className="animate-spin"  /> : <HugeiconsIcon icon={Upload} size={12}  />}
              Upload
            </Button>
          </div>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto min-h-0">
          {loading ? (
            <div className="flex flex-col items-center justify-center h-full gap-3 text-muted-foreground">
              <HugeiconsIcon icon={Loader2} className="h-8 w-8 animate-spin opacity-30"  />
              <p className="text-sm">Loading…</p>
            </div>
          ) : displayed.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-full gap-4 text-muted-foreground select-none">
              <HugeiconsIcon icon={FolderOpen} size={64} className="opacity-10" strokeWidth={1}  />
              <p className="text-sm font-medium">
                {query ? `No results for "${query}"` : 'This folder is empty'}
              </p>
              {!query && (
                <Button
                  size="sm" variant="outline"
                  onClick={() => fileInputRef.current?.click()}
                  className="gap-2"
                >
                  <HugeiconsIcon icon={Upload} size={13}  /> Upload files
                </Button>
              )}
            </div>

          /* ── LIST VIEW ─────────────────────────────────────────────── */
          ) : view === 'list' ? (
            <table className="w-full text-[13px] border-collapse">
              <thead className="sticky top-0 z-10 bg-background/95 backdrop-blur-sm">
                <tr className="border-b border-border/30">
                  <th className="text-left px-4 py-2.5 w-full">
                    <SortHeader label="Name" sortKey="name" current={sortKey} dir={sortDir} onSort={handleSort} />
                  </th>
                  <th className="text-right px-4 py-2.5 w-28 hidden sm:table-cell">
                    <SortHeader label="Size" sortKey="size" current={sortKey} dir={sortDir} onSort={handleSort} />
                  </th>
                  <th className="text-right px-4 py-2.5 w-36 hidden md:table-cell">
                    <SortHeader label="Modified" sortKey="modified" current={sortKey} dir={sortDir} onSort={handleSort} />
                  </th>
                  <th className="w-8 px-2" />
                </tr>
              </thead>
              <tbody>
                {displayed.map(item => (
                  <tr
                    key={item.path}
                    className={cn(
                      'group/row border-b border-border/10 last:border-0 cursor-pointer transition-colors select-none',
                      selected === item.path
                        ? 'bg-accent/10 text-foreground'
                        : 'hover:bg-muted/30'
                    )}
                    onClick={() => {
                      if (item.type === 'folder') { nav(item.path); return; }
                      setSelected(s => s === item.path ? null : item.path);
                    }}
                  >
                    <td className="px-4 py-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <ItemIcon item={item} size={16} />
                        <span className="truncate font-medium">{item.name}</span>
                        {item.type === 'folder' && (
                          <Badge variant="outline" className="text-[9px] h-4 px-1 ml-1 hidden group-hover/row:inline-flex">
                            folder
                          </Badge>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-2 text-right text-muted-foreground tabular-nums hidden sm:table-cell">
                      {item.type === 'file' ? fmtBytes(item.size) : '—'}
                    </td>
                    <td className="px-4 py-2 text-right text-muted-foreground hidden md:table-cell">
                      {fmtDate(item.modified)}
                    </td>
                    <td className="px-2 py-2">
                      <ItemMenu item={item} onDownload={handleDownload} onDelete={handleDelete} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

          /* ── GRID VIEW ─────────────────────────────────────────────── */
          ) : (
            <div className="p-4 grid grid-cols-[repeat(auto-fill,minmax(96px,1fr))] gap-2">
              {displayed.map(item => (
                <button
                  key={item.path}
                  className={cn(
                    'group/tile flex flex-col items-center gap-2 p-3 rounded-xl text-center transition-all cursor-pointer select-none',
                    selected === item.path
                      ? 'bg-accent/15 ring-1 ring-accent/40'
                      : 'hover:bg-muted/40'
                  )}
                  onClick={() => {
                    if (item.type === 'folder') { nav(item.path); return; }
                    setSelected(s => s === item.path ? null : item.path);
                  }}
                  onDoubleClick={() => item.type === 'folder' && nav(item.path)}
                >
                  <GridIcon item={item} />
                  <span className="text-[11px] font-medium leading-tight line-clamp-2 w-full text-center break-words">
                    {item.name}
                  </span>
                  {item.type === 'file' && (
                    <span className="text-[10px] text-muted-foreground/60">{fmtBytes(item.size)}</span>
                  )}
                  {/* Hover actions */}
                  <div className="hidden group-hover/tile:flex gap-1 mt-0.5">
                    {item.type === 'file' && (
                      <button
                        onClick={e => { e.stopPropagation(); handleDownload(item); }}
                        className="h-5 w-5 flex items-center justify-center rounded bg-muted/60 hover:bg-muted text-muted-foreground hover:text-foreground"
                      >
                        <HugeiconsIcon icon={Download} size={10}  />
                      </button>
                    )}
                    <button
                      onClick={e => { e.stopPropagation(); handleDelete(item); }}
                      className="h-5 w-5 flex items-center justify-center rounded bg-muted/60 hover:bg-destructive/20 text-muted-foreground hover:text-destructive"
                    >
                      <HugeiconsIcon icon={Trash2} size={10}  />
                    </button>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Status bar */}
        <div className="flex items-center justify-between px-4 h-7 border-t border-border/20 bg-background/80 text-[11px] text-muted-foreground/60 flex-shrink-0">
          <span>
            {query
              ? `${displayed.length} result${displayed.length !== 1 ? 's' : ''}`
              : `${displayed.length} item${displayed.length !== 1 ? 's' : ''}`}
            {displayed.filter(i => i.type === 'file').length > 0 && (
              <> · {fmtBytes(displayed.filter(i => i.type === 'file').reduce((a, i) => a + i.size, 0))}</>
            )}
          </span>
          <span className={storePct >= 90 ? 'text-amber-500' : ''}>{fmtBytes(storageUsed)} used</span>
        </div>
      </div>

      {/* New folder dialog */}
      <Dialog open={newFolderOpen} onOpenChange={setNewFolderOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-sm font-semibold">New Folder</DialogTitle>
          </DialogHeader>
          <Input
            autoFocus
            value={newFolderName}
            onChange={e => setNewFolderName(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') handleCreateFolder(); if (e.key === 'Escape') setNewFolderOpen(false); }}
            placeholder="Folder name"
            className="text-sm"
          />
          <DialogFooter>
            <Button variant="ghost" size="sm" onClick={() => setNewFolderOpen(false)}>Cancel</Button>
            <Button size="sm" onClick={handleCreateFolder} disabled={!newFolderName.trim()}>Create</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
