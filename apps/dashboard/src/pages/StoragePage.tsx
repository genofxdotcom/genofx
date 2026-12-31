/**
 * StoragePage — Cloud Storage Service (R2-backed, UI abstraction)
 *
 * Architecture:
 *   Root (/)          → Bucket list (top-level folders)
 *   Bucket (/name)    → File list inside bucket
 *   Settings tab      → Public access toggle (UI-ready, backend flag TBD)
 *
 * Backend unchanged: /api/drive/list, upload, delete, mkdir
 */
import { HugeiconsIcon } from '@hugeicons/react';
import {
  ArrowLeft01Icon as ArrowLeft, BucketIcon as Bucket, Cancel01Icon as X,
  CloudUploadIcon, Copy01Icon as Copy, Database01Icon,
  Delete01Icon as Trash2, Download01Icon as Download,
  File01Icon as File, File01Icon as FileText,
  Film01Icon as Film, Folder02Icon as FolderOpen,
  HardDriveIcon, Image02Icon as Image,
  Link01Icon as Link, ListViewIcon as List, LockPasswordIcon,
  MoreVerticalIcon as MoreVertical, MusicNote01Icon as Music,
  PlusSignIcon as Plus, RefreshIcon as RefreshCw,
  Search01Icon as Search, Settings01Icon as Settings,
  Shield01Icon, Upload01Icon as Upload,
  ViewIcon, GlobeIcon as Globe,
} from '@hugeicons/core-free-icons';
import { useState, useEffect, useCallback, useMemo } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import { toast } from 'sonner';
import { KoboyoIcon } from '@/components/illustrations/KoboyoIcons';
import { useAuthFetch } from '@/hooks/useAuthFetch';
import { useDialogs } from '@/components/dialogs/DialogsProvider';
import { StatCard } from '@/components/StatCard';
import { PageHeader } from '@/components/services/ResourceList';
import { ServiceHero } from '@/components/services/ServiceHero';

interface FileItem {
  name: string;
  path: string;
  type: 'file' | 'folder';
  size: number;
  lastModified: string;
  contentType?: string;
  objects?: number | null;   // buckets: object count (stats=1)
  partial?: boolean;         // buckets: counts are a lower bound (very large bucket)
}

function formatSize(bytes: number): string {
  if (bytes === 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function getFileIcon(item: FileItem) {
  if (item.type === 'folder') return <HugeiconsIcon icon={FolderOpen} className="h-5 w-5 text-amber-400" />;
  const ext = item.name.split('.').pop()?.toLowerCase() || '';
  if (['jpg','jpeg','png','gif','svg','webp'].includes(ext)) return <HugeiconsIcon icon={Image} className="h-5 w-5 text-pink-400" />;
  if (['mp4','webm','avi','mov'].includes(ext)) return <HugeiconsIcon icon={Film} className="h-5 w-5 text-sky-400" />;
  if (['mp3','wav','ogg','flac'].includes(ext)) return <HugeiconsIcon icon={Music} className="h-5 w-5 text-green-400" />;
  if (['js','ts','py','rs','go','java','cpp','html','css','json'].includes(ext)) return <HugeiconsIcon icon={File} className="h-5 w-5 text-blue-400" />;
  if (['zip','tar','gz','rar','7z'].includes(ext)) return <HugeiconsIcon icon={FileText} className="h-5 w-5 text-orange-400" />;
  return <HugeiconsIcon icon={FileText} className="h-5 w-5 text-gray-400" />;
}

// ═════════════════════════════════════════════════════════════════════════════
// ROOT: Account Storage — Bucket List
// ═════════════════════════════════════════════════════════════════════════════
function StorageHome({ onOpenBucket }: { onOpenBucket: (name: string) => void }) {
  const authFetch = useAuthFetch();
  const { confirm } = useDialogs();
  const [buckets, setBuckets] = useState<FileItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);
  const [newBucketName, setNewBucketName] = useState('');
  const [storageUsed, setStorageUsed] = useState(0);
  const [storageLimit, setStorageLimit] = useState(1 * 1024 * 1024 * 1024); // 1GB free default
  const [storageOverageCost, setStorageOverageCost] = useState('$0.08/GB/month');
  const [plan, setPlan] = useState<'free' | 'enterprise'>('free');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [res, billingRes] = await Promise.all([
        authFetch('/api/drive/list?path=/&stats=1'),
        authFetch('/api/billing/status').catch(() => null),
      ]);
      if (res.ok) {
        const data = await res.json();
        const items = (data.items || []).map((item: any) => ({
          name: item.name, path: '/' + item.name + '/',
          type: item.type || 'folder', size: item.size || 0,
          lastModified: item.lastModified || item.modified || null,   // the API field is `modified`
          objects: item.objects ?? null, partial: !!item.partial,
        }));
        setBuckets(items.filter((i: FileItem) => i.type === 'folder'));
        // the list API never sent storageUsed (so 'Used' was always empty): use the sum of the bucket stats
        setStorageUsed(data.storageUsed !== undefined ? data.storageUsed : items.reduce((t: number, i: any) => t + (i.size || 0), 0));
      }
      if (billingRes?.ok) {
        const d = await billingRes.json();
        setPlan(d.plan === 'enterprise' ? 'enterprise' : 'free');
        setStorageLimit(d.plan === 'enterprise' ? Infinity : 1 * 1024 * 1024 * 1024);
        setStorageOverageCost(d.plan === 'enterprise' ? '$0.08/GB/month from credits' : 'Hard cap — upgrade to add storage');
      }
    } catch {}
    setLoading(false);
  }, [authFetch]);

  useEffect(() => { load(); }, [load]);

  const handleCreate = async () => {
    if (!newBucketName.trim()) return;
    try {
      const res = await authFetch('/api/drive/mkdir', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: newBucketName.trim(), path: '/' }),
      });
      if (res.ok) {
        toast.success(`Bucket "${newBucketName}" created`);
        setCreateOpen(false); setNewBucketName(''); load();
      } else toast.error('Failed to create bucket');
    } catch { toast.error('Failed to create bucket'); }
  };

  const handleDeleteBucket = async (name: string) => {
    if (!(await confirm({ title: `Delete bucket "${name}"?`, description: 'This deletes ALL its contents. This cannot be undone.', confirmText: 'Delete', variant: 'danger' }))) return;
    try {
      const res = await authFetch('/api/drive/delete-folder', {
        method: 'DELETE', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: `/${name}` }),
      });
      if (res.ok) { toast.success(`Bucket "${name}" deleted`); load(); }
      else toast.error('Failed to delete bucket');
    } catch { toast.error('Failed to delete bucket'); }
  };

  const totalSize = buckets.reduce((s, b) => s + (b.size || 0), 0);
  const pct = plan === 'enterprise' && storageLimit === Infinity ? 0 : Math.min(100, (storageUsed / storageLimit) * 100);

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6 pb-20">
      {/* Header */}
      <ServiceHero art="storage" title="Storage" />
      <PageHeader
        title="Account storage"
        subtitle="Object storage for apps, assets, and backups"
        actions={
          <Button onClick={() => setCreateOpen(true)} className="gap-1.5">
            <HugeiconsIcon icon={Plus} className="h-4 w-4" /> New bucket
          </Button>
        }
      />

      {/* Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard icon={Bucket} label="Buckets" value={buckets.length} color="text-foreground/80" />
        <StatCard icon={HardDriveIcon} label="Used" value={formatSize(storageUsed)} color="text-blue-500" />
        <StatCard icon={Globe} label="Bandwidth" value="$0" sub="no egress fees" color="text-green-500" />
        <StatCard icon={Shield01Icon} label="Encryption" value="AES-256" sub="at rest" color="text-sky-500" />
      </div>

      {/* Storage bar */}
      <div className="flex items-center gap-3 p-3 rounded-lg bg-muted/30 border border-border/30">
        <HugeiconsIcon icon={HardDriveIcon} className="h-4 w-4 text-muted-foreground" />
        <div className="flex-1">
          <div className="h-2 rounded-full bg-muted overflow-hidden">
            <div className="h-full rounded-full bg-accent transition-all" style={{ width: `${pct}%` }} />
          </div>
        </div>
        <span className="text-xs text-muted-foreground whitespace-nowrap">
          {formatSize(storageUsed)} / {plan === 'enterprise' ? '∞' : formatSize(storageLimit)}
          {plan === 'free' && storageUsed > storageLimit && (
            <span className="text-red-500 ml-1.5">Over limit</span>
          )}
        </span>
      </div>

      {/* Bucket grid */}
      {loading ? (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
          {[1,2,3,4].map(i => <div key={i} className="h-32 rounded-xl bg-muted/30 animate-pulse" />)}
        </div>
      ) : buckets.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 text-center">
          <KoboyoIcon name="empty-box" className="h-20 w-auto text-muted-foreground/25 mb-4" />
          <h3 className="text-base font-semibold mb-1">No buckets yet</h3>
          <p className="text-sm text-muted-foreground mb-4 max-w-sm">Create a bucket to start uploading files. Each bucket is isolated and can have its own access rules.</p>
          <Button onClick={() => setCreateOpen(true)} className="gap-1.5">
            <HugeiconsIcon icon={Plus} className="h-4 w-4" /> Create bucket
          </Button>
        </div>
      ) : (
        <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3" aria-label="Buckets">
          {buckets.map(bucket => {
            const share = totalSize > 0 ? Math.max(2, Math.round(((bucket.size || 0) / totalSize) * 100)) : 0;
            return (
              <li key={bucket.name} className="relative rounded-xl ring-1 ring-border bg-card hover:ring-foreground/25 focus-within:ring-2 focus-within:ring-accent">
                {/* the whole card opens the bucket; the menu is a separate control (no nested interactive elements) */}
                <button type="button" onClick={() => onOpenBucket(bucket.name)} className="w-full text-left rounded-xl px-4 pt-3.5 pb-3 focus:outline-none" aria-label={`Open bucket ${bucket.name}`}>
                  <div className="flex items-start gap-3 pr-8">
                    <span className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent/10 text-foreground/80" aria-hidden>
                      <HugeiconsIcon icon={Bucket} className="h-4 w-4" />
                    </span>
                    <span className="grid gap-0.5 min-w-0">
                      <span className="text-sm font-medium truncate">{bucket.name}</span>
                      <span className="text-xs text-muted-foreground">
                        {bucket.objects == null ? 'Open to see files' : bucket.objects === 0 ? 'Empty' : `${bucket.objects.toLocaleString()}${bucket.partial ? '+' : ''} object${bucket.objects === 1 ? '' : 's'}`}
                      </span>
                    </span>
                  </div>
                  <dl className="mt-3.5 grid grid-cols-2 gap-x-3 text-xs">
                    <div className="grid gap-0.5"><dt className="text-muted-foreground">Size</dt><dd className="font-medium tabular-nums">{bucket.size ? formatSize(bucket.size) : '0 B'}</dd></div>
                    <div className="grid gap-0.5"><dt className="text-muted-foreground">Last change</dt><dd className="font-medium">{bucket.lastModified ? new Date(bucket.lastModified).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : '—'}</dd></div>
                  </dl>
                  <div className="mt-3 h-1 rounded-full bg-muted overflow-hidden" role="img" aria-label={`${share}% of your stored data`}>
                    <div className="h-full rounded-full bg-accent" style={{ width: `${share}%` }} />
                  </div>
                </button>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button type="button" aria-label={`Actions for ${bucket.name}`} className="absolute right-2 top-2.5 h-7 w-7 inline-flex items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground data-[state=open]:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent">
                      <HugeiconsIcon icon={MoreVertical} className="h-4 w-4" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-44">
                    <DropdownMenuItem onClick={() => onOpenBucket(bucket.name)}><HugeiconsIcon icon={Bucket} className="h-3.5 w-3.5 mr-2" /> Open</DropdownMenuItem>
                    <DropdownMenuItem className="text-destructive" onClick={() => handleDeleteBucket(bucket.name)}><HugeiconsIcon icon={Trash2} className="h-3.5 w-3.5 mr-2" /> Delete bucket</DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </li>
            );
          })}
        </ul>
      )}

      {/* Create dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>Create bucket</DialogTitle></DialogHeader>
          <div className="space-y-3 py-2">
            <Input
              placeholder="my-bucket"
              value={newBucketName}
              onChange={e => setNewBucketName(e.target.value.replace(/[^a-z0-9_-]/g, '').toLowerCase())}
              onKeyDown={e => e.key === 'Enter' && handleCreate()}
              autoFocus
            />
            <p className="text-xs text-muted-foreground">Lowercase, numbers, hyphens, underscores only.</p>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button onClick={handleCreate} disabled={!newBucketName.trim()}>Create</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ═════════════════════════════════════════════════════════════════════════════
// BUCKET VIEW: Storage Tab + Settings Tab
// ═════════════════════════════════════════════════════════════════════════════
function BucketView({ bucketName, onBack }: { bucketName: string; onBack: () => void }) {
  const authFetch = useAuthFetch();
  const { confirm } = useDialogs();
  const [tab, setTab] = useState('storage');
  const [files, setFiles] = useState<FileItem[]>([]);
  const [currentPath, setCurrentPath] = useState(`/${bucketName}/`);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState<'list' | 'grid'>('list');
  const [uploadOpen, setUploadOpen] = useState(false);
  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [publicAccess, setPublicAccess] = useState(false);
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(new Set());
  const [dragOver, setDragOver] = useState(false);
  const [previewItem, setPreviewItem] = useState<FileItem | null>(null);
  const [downloading, setDownloading] = useState<string | null>(null);

  const isRoot = currentPath === `/${bucketName}/`;

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await authFetch(`/api/drive/list?path=${encodeURIComponent(currentPath)}`);
      if (res.ok) {
        const data = await res.json();
        setFiles((data.items || []).map((item: any) => ({
          name: item.name,
          path: currentPath + (currentPath.endsWith('/') ? '' : '/') + item.name + (item.type === 'folder' ? '/' : ''),
          type: item.type || 'file', size: item.size || 0,
          lastModified: item.lastModified || item.modified || null,   // the API field is `modified`
          contentType: item.contentType || null,
        })));
      }
    } catch {}
    setLoading(false);
  }, [currentPath, authFetch]);

  useEffect(() => { load(); }, [load]);

  const navigateToFolder = (folder: FileItem) => {
    setCurrentPath(folder.path.endsWith('/') ? folder.path : folder.path + '/');
  };
  const navigateUp = () => {
    const parts = currentPath.replace(/\/$/, '').split('/').filter(Boolean);
    parts.pop();
    setCurrentPath(parts.length >= 1 ? '/' + parts.join('/') + '/' : `/${bucketName}/`);
  };

  const handleDelete = async (item: FileItem) => {
    if (!(await confirm({ title: `Delete "${item.name}"?`, description: 'This cannot be undone.', confirmText: 'Delete', variant: 'danger' }))) return;
    try {
      const res = await authFetch('/api/drive/delete', {
        method: 'DELETE', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: item.path }),
      });
      if (res.ok) { toast.success(`Deleted "${item.name}"`); load(); }
      else toast.error('Failed to delete');
    } catch { toast.error('Failed to delete'); }
  };

  const handleCreateFolder = async () => {
    if (!newFolderName.trim()) return;
    try {
      const res = await authFetch('/api/drive/mkdir', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: newFolderName.trim(), path: currentPath }),
      });
      if (res.ok) {
        toast.success(`Folder "${newFolderName}" created`);
        setNewFolderOpen(false); setNewFolderName(''); load();
      } else toast.error('Failed to create folder');
    } catch { toast.error('Failed to create folder'); }
  };

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList) return;
    for (const file of Array.from(fileList)) {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('path', currentPath);
      try {
        const token = localStorage.getItem('genofx:token') || '';
        const base = import.meta.env.VITE_API_BASE || 'https://api.genofx.com';
        const res = await fetch(`${base}/api/drive/upload`, {
          method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: formData,
        });
        if (res.ok) toast.success(`Uploaded "${file.name}"`);
        else toast.error(`Failed to upload "${file.name}"`);
      } catch { toast.error(`Failed to upload "${file.name}"`); }
    }
    setUploadOpen(false); load();
  };

  const copyShareLink = (item: FileItem) => {
    const url = `${window.location.origin}/share/file?bucket=${encodeURIComponent(bucketName)}&path=${encodeURIComponent(item.path)}`;
    navigator.clipboard.writeText(url);
    toast.success('Share link copied');
  };

  const toggleSelect = (path: string) => {
    setSelectedPaths(prev => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path); else next.add(path);
      return next;
    });
  };

  const handleDownload = async (item: FileItem) => {
    setDownloading(item.path);
    try {
      const res = await authFetch(`/api/drive/download?path=${encodeURIComponent(item.path)}`);
      if (res.ok) {
        const { url } = await res.json();
        window.open(url, '_blank');
      } else toast.error('Failed to generate download URL');
    } catch { toast.error('Download failed'); }
    setDownloading(null);
  };

  const isImage = (item: FileItem) => {
    const ext = item.name.split('.').pop()?.toLowerCase() || '';
    return ['jpg', 'jpeg', 'png', 'gif', 'svg', 'webp'].includes(ext);
  };

  const handleDropUpload = async (e: React.DragEvent) => {
    e.preventDefault(); e.stopPropagation(); setDragOver(false);
    const dropped = e.dataTransfer.files;
    if (!dropped.length) return;
    for (const file of Array.from(dropped)) {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('path', currentPath);
      try {
        const token = localStorage.getItem('genofx:token') || '';
        const base = import.meta.env.VITE_API_BASE || 'https://api.genofx.com';
        const res = await fetch(`${base}/api/drive/upload`, {
          method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: formData,
        });
        if (res.ok) toast.success(`Uploaded "${file.name}"`);
        else toast.error(`Failed to upload "${file.name}"`);
      } catch { toast.error(`Failed to upload "${file.name}"`); }
    }
    load();
  };

  const filtered = files.filter(f => !searchQuery || f.name.toLowerCase().includes(searchQuery.toLowerCase()))
    .sort((a, b) => { if (a.type === 'folder' && b.type !== 'folder') return -1; if (a.type !== 'folder' && b.type === 'folder') return 1; return a.name.localeCompare(b.name); });

  const bread = currentPath.split('/').filter(Boolean);

  return (
    <div className="flex flex-col h-full">
      {/* Top bar */}
      <div className="flex items-center justify-between px-6 py-3 border-b border-border/30 bg-card/5 flex-shrink-0">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="sm" className="h-7 gap-1" onClick={onBack}>
            <HugeiconsIcon icon={ArrowLeft} className="h-3.5 w-3.5" /> Buckets
          </Button>
          <span className="text-muted-foreground" aria-hidden>/</span>
          <h1 className="text-sm font-semibold">{bucketName}</h1>
          <span className="text-xs text-muted-foreground tabular-nums">{files.filter((f) => f.type === 'file').length} files · {files.filter((f) => f.type === 'folder').length} folders here · {formatSize(files.reduce((a, f) => a + (f.size || 0), 0)) === '—' ? '0 B' : formatSize(files.reduce((a, f) => a + (f.size || 0), 0))}</span>
        </div>
        <Tabs value={tab} onValueChange={setTab} className="w-auto">
          <TabsList className="h-8">
            <TabsTrigger value="storage" className="text-xs h-6 px-3">Storage</TabsTrigger>
            <TabsTrigger value="settings" className="text-xs h-6 px-3">Settings</TabsTrigger>
          </TabsList>
        </Tabs>
      </div>

      {/* Storage Tab */}
      {tab === 'storage' && (
        <div className="flex-1 flex flex-col p-4 gap-3 overflow-auto">
          {/* Toolbar */}
          <div className="flex items-center gap-2 flex-wrap">
            <Button variant="ghost" size="icon" className="h-8 w-8" onClick={navigateUp} disabled={isRoot} aria-label="Up one folder">
              <HugeiconsIcon icon={ArrowLeft} className="h-4 w-4" />
            </Button>
            <nav aria-label="Folder path" className="flex items-center gap-1 text-sm text-muted-foreground min-w-0">
              {bread.map((crumb, i) => (
                <span key={i} className="flex items-center gap-1 min-w-0">
                  {i > 0 && <span aria-hidden>/</span>}
                  {i === bread.length - 1
                    ? <span className="text-foreground font-medium truncate" aria-current="page">{crumb}</span>
                    : <button type="button" className="hover:text-foreground hover:underline truncate" onClick={() => setCurrentPath('/' + bread.slice(0, i + 1).join('/') + '/')}>{crumb}</button>}
                </span>
              ))}
            </nav>
            <div className="ml-auto flex items-center gap-2">
              <Button variant="outline" size="sm" className="h-7 text-xs gap-1" onClick={() => setNewFolderOpen(true)}>
                <HugeiconsIcon icon={Plus} className="h-3.5 w-3.5" /> Folder
              </Button>
              <Button size="sm" className="h-7 text-xs gap-1" onClick={() => setUploadOpen(true)}>
                <HugeiconsIcon icon={Upload} className="h-3.5 w-3.5" /> Upload
              </Button>
              <div className="relative">
                <HugeiconsIcon icon={Search} className="absolute left-2 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                <Input placeholder="Search this folder" aria-label="Search this folder" value={searchQuery} onChange={e => setSearchQuery(e.target.value)} className="h-7 pl-7 w-48 text-sm" />
              </div>
              <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => setViewMode(v => v === 'list' ? 'grid' : 'list')} aria-label={viewMode === 'list' ? 'Show as grid' : 'Show as list'}>
                <HugeiconsIcon icon={viewMode === 'list' ? List : ViewIcon} className="h-3.5 w-3.5" />
              </Button>
              <Button variant="ghost" size="icon" className="h-7 w-7" onClick={load} aria-label="Refresh">
                <HugeiconsIcon icon={RefreshCw} className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>

          {/* Bulk actions */}
          {selectedPaths.size > 0 && (
            <div className="flex items-center gap-2 p-2 rounded-lg bg-accent/5 border border-accent/20 text-xs">
              <span className="font-medium">{selectedPaths.size} selected</span>
              <Button variant="ghost" size="sm" className="h-6 text-xs text-destructive" onClick={async () => {
                if (!(await confirm({ title: `Delete ${selectedPaths.size} items?`, description: 'This cannot be undone.', confirmText: 'Delete', variant: 'danger' }))) return;
                // TODO: bulk delete
                setSelectedPaths(new Set());
              }}>
                <HugeiconsIcon icon={Trash2} className="h-3 w-3 mr-1" /> Delete
              </Button>
              <Button variant="ghost" size="sm" className="h-6 text-xs" onClick={() => setSelectedPaths(new Set())}>
                Cancel
              </Button>
            </div>
          )}

          {/* File list */}
          <div className={`flex-1 overflow-auto ${dragOver ? 'ring-2 ring-accent/40 ring-inset' : ''}`}
            onDragEnter={e => { e.preventDefault(); setDragOver(true); }}
            onDragOver={e => e.preventDefault()}
            onDragLeave={e => { e.preventDefault(); setDragOver(false); }}
            onDrop={handleDropUpload}
          >
            {dragOver && (
              <div className="absolute inset-0 bg-accent/5 border-2 border-dashed border-accent/30 rounded-xl flex items-center justify-center z-10 pointer-events-none">
                <div className="text-center">
                  <HugeiconsIcon icon={CloudUploadIcon} className="h-12 w-12 text-muted-foreground mx-auto mb-2" />
                  <p className="text-sm text-foreground/80 font-medium">Drop files here to upload</p>
                </div>
              </div>
            )}
            {loading ? (
              <div className="flex-1 flex items-center justify-center h-full"><HugeiconsIcon icon={RefreshCw} className="h-6 w-6 animate-spin text-muted-foreground" /></div>
            ) : filtered.length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center h-full text-muted-foreground gap-3">
                <KoboyoIcon name="empty-box" className="h-16 w-auto opacity-25" />
                <p className="text-sm">{searchQuery ? 'No files match' : 'This bucket is empty'}</p>
                <Button size="sm" variant="outline" onClick={() => setUploadOpen(true)}>
                  <HugeiconsIcon icon={Upload} className="h-4 w-4 mr-1.5" /> Upload files
                </Button>
              </div>
            ) : viewMode === 'list' ? (
              <div className="border border-border/60 rounded-lg overflow-hidden">
                <table className="w-full text-sm">
                  <thead><tr className="bg-muted/30 border-b">
                    <th className="w-8 p-2"><input type="checkbox" className="h-3.5 w-3.5" onChange={e => {
                      if (e.target.checked) setSelectedPaths(new Set(filtered.map(f => f.path)));
                      else setSelectedPaths(new Set());
                    }} /></th>
                    <th className="text-left p-2.5 font-medium text-muted-foreground">Name</th>
                    <th className="text-left p-2.5 font-medium text-muted-foreground w-24">Size</th>
                    <th className="text-left p-2.5 font-medium text-muted-foreground w-36">Modified</th>
                    <th className="w-10" />
                  </tr></thead>
                  <tbody>
                    {filtered.map(item => (
                      <tr key={item.path} className="border-b last:border-0 hover:bg-muted/20 group">
                        <td className="p-2"><input type="checkbox" className="h-3.5 w-3.5" checked={selectedPaths.has(item.path)} onChange={() => toggleSelect(item.path)} /></td>
                        <td className="p-2.5">
                          <button className="flex items-center gap-2.5 text-left w-full" onClick={() => {
                            if (item.type === 'folder') navigateToFolder(item);
                            else if (isImage(item)) setPreviewItem(item);
                          }}>
                            {getFileIcon(item)}
                            <span className="truncate">{item.name}</span>
                          </button>
                        </td>
                        <td className="p-2.5 text-muted-foreground text-xs">{formatSize(item.size)}</td>
                        <td className="p-2.5 text-muted-foreground text-xs">{item.lastModified ? new Date(item.lastModified).toLocaleDateString() : '—'}</td>
                        <td className="p-2.5">
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <button className="h-8 w-8 inline-flex items-center justify-center rounded-md text-muted-foreground hover:bg-muted/60 hover:text-foreground data-[state=open]:bg-muted/60 opacity-0 group-hover:opacity-100 transition-opacity">
                                <HugeiconsIcon icon={MoreVertical} className="h-4 w-4" />
                              </button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="w-44">
                              {isImage(item) && (
                                <DropdownMenuItem onClick={() => setPreviewItem(item)}>
                                  <HugeiconsIcon icon={ViewIcon} className="h-3.5 w-3.5 mr-2" /> Preview
                                </DropdownMenuItem>
                              )}
                              <DropdownMenuItem onClick={() => copyShareLink(item)}>
                                <HugeiconsIcon icon={Link} className="h-3.5 w-3.5 mr-2" /> Copy link
                              </DropdownMenuItem>
                              <DropdownMenuItem onClick={() => handleDownload(item)} disabled={downloading === item.path}>
                                <HugeiconsIcon icon={Download} className="h-3.5 w-3.5 mr-2" /> {downloading === item.path ? '...' : 'Download'}
                              </DropdownMenuItem>
                              <DropdownMenuItem className="text-destructive" onClick={() => handleDelete(item)}>
                                <HugeiconsIcon icon={Trash2} className="h-3.5 w-3.5 mr-2" /> Delete
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3">
                {filtered.map(item => (
                  <Card key={item.path} className="cursor-pointer hover:ring-foreground/25 border-transparent ring-1 ring-border relative group"
                    onClick={() => {
                      if (item.type === 'folder') navigateToFolder(item);
                      else if (isImage(item)) setPreviewItem(item);
                    }}
                  >
                    <CardContent className="p-3 flex flex-col items-center gap-2 text-center">
                      <div className="h-10 w-10 flex items-center justify-center">{getFileIcon(item)}</div>
                      <p className="text-xs font-medium truncate w-full">{item.name}</p>
                      <p className="text-[10px] text-muted-foreground">{formatSize(item.size)}</p>
                      {item.type === 'file' && (
                        <div className="absolute top-1 right-1 opacity-0 group-hover:opacity-100 transition-opacity flex gap-0.5">
                          <Button variant="ghost" size="icon" className="h-5 w-5" onClick={e => { e.stopPropagation(); handleDownload(item); }}>
                            <HugeiconsIcon icon={Download} className="h-3 w-3" />
                          </Button>
                        </div>
                      )}
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Settings Tab */}
      {tab === 'settings' && (
        <div className="flex-1 p-6 max-w-2xl space-y-6">
          <div>
            <h3 className="text-lg font-semibold">Bucket Settings</h3>
            <p className="text-sm text-muted-foreground">Manage access and behavior for <code className="text-xs bg-muted px-1 rounded">{bucketName}</code></p>
          </div>

          <div className="space-y-4 p-4 rounded-xl border border-border/30 bg-card/20">
            <div className="flex items-center justify-between">
              <div>
                <Label className="text-sm font-medium">Public Access</Label>
                <p className="text-xs text-muted-foreground">Allow anyone to read files in this bucket</p>
              </div>
              <Switch checked={publicAccess} onCheckedChange={setPublicAccess} />
            </div>
            {publicAccess && (
              <div className="p-3 rounded-lg bg-muted/30 text-xs space-y-1">
                <p className="text-muted-foreground">Public URL pattern:</p>
                <code className="block text-foreground/80">https://cdn.genofx.com/{bucketName}/file-name</code>
                <p className="text-muted-foreground mt-1">Files are accessible without authentication.</p>
              </div>
            )}
          </div>


          <div className="pt-4 border-t border-border/20">
            <Button variant="destructive" size="sm" className="gap-1.5" onClick={async () => {
              if (!(await confirm({ title: `Delete bucket "${bucketName}"?`, description: 'This deletes ALL its contents. This cannot be undone.', confirmText: 'Delete', variant: 'danger' }))) return;
              const r = await authFetch('/api/drive/delete-folder', {
                method: 'DELETE', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ path: `/${bucketName}` }),
              });
              if (r.ok) { toast.success('Bucket deleted'); onBack(); }
              else toast.error('Failed to delete bucket');
            }}>
              <HugeiconsIcon icon={Trash2} className="h-3.5 w-3.5" /> Delete Bucket
            </Button>
          </div>
        </div>
      )}

      {/* Upload dialog */}
      <Dialog open={uploadOpen} onOpenChange={setUploadOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Upload Files</DialogTitle></DialogHeader>
          <div className="border-2 border-dashed border-border rounded-lg p-8 text-center">
            <HugeiconsIcon icon={CloudUploadIcon} className="h-10 w-10 mx-auto text-muted-foreground mb-3" />
            <p className="text-sm text-muted-foreground mb-3">Drop files here or click to browse</p>
            <Input type="file" multiple onChange={handleUpload} className="max-w-xs mx-auto" />
          </div>
        </DialogContent>
      </Dialog>

      {/* New folder dialog */}
      <Dialog open={newFolderOpen} onOpenChange={setNewFolderOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>New Folder</DialogTitle></DialogHeader>
          <Input placeholder="Folder name" value={newFolderName} onChange={e => setNewFolderName(e.target.value)} onKeyDown={e => e.key === 'Enter' && handleCreateFolder()} autoFocus />
          <DialogFooter>
            <Button variant="outline" onClick={() => setNewFolderOpen(false)}>Cancel</Button>
            <Button onClick={handleCreateFolder} disabled={!newFolderName.trim()}>Create</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Image Preview Dialog */}
      <Dialog open={!!previewItem} onOpenChange={open => { if (!open) setPreviewItem(null); }}>
        <DialogContent className="sm:max-w-3xl p-1 bg-black/90 border-none">
          <DialogHeader className="sr-only"><DialogTitle>{previewItem?.name}</DialogTitle></DialogHeader>
          <div className="flex items-center justify-center min-h-[300px]">
            {previewItem && (
              <img
                src={`${import.meta.env.VITE_API_BASE || 'https://api.genofx.com'}/api/drive/download?path=${encodeURIComponent(previewItem.path)}&inline=1`}
                alt={previewItem.name}
                className="max-w-full max-h-[70vh] object-contain rounded-lg"
                onError={() => { toast.error('Preview unavailable'); setPreviewItem(null); }}
              />
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ═════════════════════════════════════════════════════════════════════════════
// MAIN PAGE
// ═════════════════════════════════════════════════════════════════════════════
export default function StoragePage() {
  const [activeBucket, setActiveBucket] = useState<string | null>(null);

  if (activeBucket) {
    return <BucketView bucketName={activeBucket} onBack={() => setActiveBucket(null)} />;
  }
  return <StorageHome onOpenBucket={setActiveBucket} />;
}
