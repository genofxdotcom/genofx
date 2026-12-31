/**
 * FileManager — Central file management for Cloud OS + Web Apps
 * 
 * Provides a web-based file manager UI connected to the user's S3 storage.
 * Both Cloud OS sessions and Web Apps read/write to the same storage prefix.
 * Uses the backend's S3 proxy API for file operations.
 * 
 * Route: /files
 */

import { HugeiconsIcon } from '@hugeicons/react';
import { GridFour as Grid } from "phosphor-react";
import { Archive01Icon as Archive, ArrowLeft01Icon as ArrowLeft, CodeIcon as FileCode, Delete01Icon as Trash2, Download01Icon as Download, File01Icon as File, File01Icon as FileText, Film01Icon as Film, Folder02Icon as FolderOpen, HardDriveIcon as HardDrive, Image02Icon as Image, ListViewIcon as List, MoreVerticalIcon as MoreVertical, MusicNote01Icon as Music, PlusSignIcon as Plus, RefreshIcon as RefreshCw, Search01Icon as Search, Upload01Icon as Upload } from '@hugeicons/core-free-icons';
import { useState, useEffect, useCallback } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { toast } from 'sonner';
import { KoboyoIcon } from '@/components/illustrations/KoboyoIcons';
import { useAuthFetch } from '@/hooks/useAuthFetch';
import { useDialogs } from '@/components/dialogs/DialogsProvider';

interface FileItem {
  name: string;
  path: string;
  type: 'file' | 'folder';
  size: number;
  lastModified: string;
  contentType?: string;
}

function getFileIcon(item: FileItem) {
  if (item.type === 'folder') return <HugeiconsIcon icon={FolderOpen} className="h-5 w-5 text-amber-400"  />;
  const ext = item.name.split('.').pop()?.toLowerCase() || '';
  if (['jpg', 'jpeg', 'png', 'gif', 'svg', 'webp'].includes(ext)) return <HugeiconsIcon icon={Image} className="h-5 w-5 text-pink-400"  />;
  if (['mp4', 'webm', 'avi', 'mov'].includes(ext)) return <HugeiconsIcon icon={Film} className="h-5 w-5 text-sky-400"  />;
  if (['mp3', 'wav', 'ogg', 'flac'].includes(ext)) return <HugeiconsIcon icon={Music} className="h-5 w-5 text-green-400"  />;
  if (['js', 'ts', 'py', 'rs', 'go', 'java', 'cpp', 'html', 'css', 'json'].includes(ext)) return <HugeiconsIcon icon={FileCode} className="h-5 w-5 text-blue-400"  />;
  if (['zip', 'tar', 'gz', 'rar', '7z'].includes(ext)) return <HugeiconsIcon icon={Archive} className="h-5 w-5 text-orange-400" />;
  if (['txt', 'md', 'pdf', 'doc', 'docx'].includes(ext)) return <HugeiconsIcon icon={FileText} className="h-5 w-5 text-gray-400"  />;
  return <HugeiconsIcon icon={File} className="h-5 w-5 text-muted-foreground"  />;
}

function formatSize(bytes: number): string {
  if (bytes === 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export default function FileManager() {
  const authFetch = useAuthFetch();
  const { confirm } = useDialogs();
  const [files, setFiles] = useState<FileItem[]>([]);
  const [currentPath, setCurrentPath] = useState('/');
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('list');
  const [uploadDialogOpen, setUploadDialogOpen] = useState(false);
  const [newFolderDialogOpen, setNewFolderDialogOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [storageUsed, setStorageUsed] = useState(0);
  const [storageLimit, setStorageLimit] = useState(2 * 1024 * 1024 * 1024); // 2GB per plan

  const loadFiles = useCallback(async () => {
    setLoading(true);
    try {
      const res = await authFetch(`/api/drive/list?path=${encodeURIComponent(currentPath)}`);
      if (res.ok) {
        const data = await res.json();
        // Backend returns { items: [...] } — map to FileItem format
        const items = (data.items || data.files || []).map((item: any) => ({
          name: item.name,
          path: currentPath + (currentPath.endsWith('/') ? '' : '/') + item.name + (item.type === 'folder' ? '/' : ''),
          type: item.type || 'file',
          size: item.size || 0,
          lastModified: item.lastModified || null,
          contentType: item.contentType || null,
        }));
        setFiles(items);
        if (data.storageUsed !== undefined) setStorageUsed(data.storageUsed);
        if (data.storageLimit !== undefined) setStorageLimit(data.storageLimit);
      } else if (res.status === 401) {
        // Not logged in — show empty state
        setFiles([]);
      } else {
        toast.error('Failed to load files');
      }
    } catch (error) {
      console.error('File listing error:', error);
      // Show empty state instead of error for first-time users
      setFiles([]);
    } finally {
      setLoading(false);
    }
  }, [currentPath, authFetch]);

  useEffect(() => { loadFiles(); }, [loadFiles]);

  const navigateToFolder = (folder: FileItem) => {
    setCurrentPath(folder.path.endsWith('/') ? folder.path : folder.path + '/');
  };

  const navigateUp = () => {
    const parts = currentPath.split('/').filter(Boolean);
    parts.pop();
    setCurrentPath(parts.length ? '/' + parts.join('/') + '/' : '/');
  };

  const handleCreateFolder = async () => {
    if (!newFolderName.trim()) return;
    try {
      const res = await authFetch('/api/drive/mkdir', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: newFolderName.trim(), path: currentPath }),
      });
      if (res.ok) {
        toast.success(`Folder "${newFolderName}" created`);
        setNewFolderDialogOpen(false);
        setNewFolderName('');
        loadFiles();
      } else {
        toast.error('Failed to create folder');
      }
    } catch { toast.error('Failed to create folder'); }
  };

  const handleDelete = async (item: FileItem) => {
    if (!(await confirm({ title: `Delete "${item.name}"?`, description: 'This cannot be undone.', confirmText: 'Delete', variant: 'danger' }))) return;
    try {
      const res = await authFetch('/api/drive/delete', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: item.path }),
      });
      if (res.ok) {
        toast.success(`Deleted "${item.name}"`);
        loadFiles();
      } else {
        toast.error('Failed to delete');
      }
    } catch { toast.error('Failed to delete'); }
  };

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;

    for (const file of Array.from(fileList)) {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('path', currentPath);

      try {
        const token = localStorage.getItem('genofx:token') || localStorage.getItem('token') || '';
        const res = await fetch(`${import.meta.env.VITE_API_BASE || import.meta.env.VITE_API_URL || 'https://api.genofx.com'}/api/drive/upload`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` },
          body: formData,
        });
        if (res.ok) {
          toast.success(`Uploaded "${file.name}"`);
          import('@/lib/track').then(({ track }) => track('file_upload', { name: file.name, size: file.size, path: currentPath }, 'files'));
        } else {
          toast.error(`Failed to upload "${file.name}"`);
        }
      } catch {
        toast.error(`Failed to upload "${file.name}"`);
      }
    }
    setUploadDialogOpen(false);
    loadFiles();
  };

  const filteredFiles = files.filter(f =>
    !searchQuery || f.name.toLowerCase().includes(searchQuery.toLowerCase())
  ).sort((a, b) => {
    if (a.type === 'folder' && b.type !== 'folder') return -1;
    if (a.type !== 'folder' && b.type === 'folder') return 1;
    return a.name.localeCompare(b.name);
  });

  const breadcrumbs = ['Root', ...currentPath.split('/').filter(Boolean)];
  const storagePercent = Math.min(100, (storageUsed / storageLimit) * 100);

  return (
    <div className="flex flex-col h-full p-6 gap-4 overflow-auto">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold ">Files</h1>
          <p className="text-sm text-muted-foreground">
            Shared storage for Cloud OS and Web Apps
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => setNewFolderDialogOpen(true)}>
            <HugeiconsIcon icon={Plus} className="h-4 w-4 mr-1.5"  />
            New Folder
          </Button>
          <Button size="sm" onClick={() => setUploadDialogOpen(true)}>
            <HugeiconsIcon icon={Upload} className="h-4 w-4 mr-1.5"  />
            Upload
          </Button>
        </div>
      </div>

      {/* Storage bar */}
      <div className="flex items-center gap-3 p-3 rounded-lg bg-muted/50 border border-border/50">
        <HugeiconsIcon icon={HardDrive} className="h-4 w-4 text-muted-foreground"  />
        <div className="flex-1">
          <div className="h-2 rounded-full bg-muted overflow-hidden">
            <div className="h-full rounded-full bg-accent transition-all" style={{ width: `${storagePercent}%` }} />
          </div>
        </div>
        <span className="text-xs text-muted-foreground whitespace-nowrap">
          {formatSize(storageUsed)} / {formatSize(storageLimit)}
        </span>
      </div>

      {/* Toolbar */}
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="icon" className="h-8 w-8" onClick={navigateUp} disabled={currentPath === '/'}>
          <HugeiconsIcon icon={ArrowLeft} className="h-4 w-4"  />
        </Button>
        <div className="flex items-center gap-1 text-xs text-muted-foreground overflow-x-auto">
          {breadcrumbs.map((crumb, i) => (
            <span key={i} className="flex items-center gap-1">
              {i > 0 && <span>/</span>}
              <span className={i === breadcrumbs.length - 1 ? 'text-foreground font-medium' : ''}>{crumb}</span>
            </span>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-2">
          <div className="relative">
            <HugeiconsIcon icon={Search} className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground"  />
            <Input placeholder="Search files..." value={searchQuery} onChange={e => setSearchQuery(e.target.value)} className="h-8 pl-8 w-48 text-xs" />
          </div>
          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={loadFiles}>
            <HugeiconsIcon icon={RefreshCw} className="h-3.5 w-3.5"  />
          </Button>
          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => setViewMode(v => v === 'list' ? 'grid' : 'list')}>
            {viewMode === 'list' ? <Grid className="h-3.5 w-3.5" /> : <HugeiconsIcon icon={List} className="h-3.5 w-3.5"  />}
          </Button>
        </div>
      </div>

      {/* File list */}
      {loading ? (
        <div className="flex-1 flex items-center justify-center">
          <HugeiconsIcon icon={RefreshCw} className="h-6 w-6 animate-spin text-muted-foreground"  />
        </div>
      ) : filteredFiles.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center text-muted-foreground gap-3">
          <KoboyoIcon name={searchQuery ? 'search' : 'empty-box'} className="h-16 w-auto opacity-25" />
          <p className="text-sm">{searchQuery ? 'No files match your search' : 'This folder is empty'}</p>
          <Button size="sm" variant="outline" onClick={() => setUploadDialogOpen(true)}>
            <HugeiconsIcon icon={Upload} className="h-4 w-4 mr-1.5"  />
            Upload files
          </Button>
        </div>
      ) : viewMode === 'list' ? (
        <div className="border rounded-lg overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-muted/30 border-b">
                <th className="text-left p-2.5 font-medium text-muted-foreground">Name</th>
                <th className="text-left p-2.5 font-medium text-muted-foreground w-24">Size</th>
                <th className="text-left p-2.5 font-medium text-muted-foreground w-36">Modified</th>
                <th className="w-10" />
              </tr>
            </thead>
            <tbody>
              {filteredFiles.map(item => (
                <tr
                  key={item.path}
                  className="border-b last:border-0 hover:bg-muted/20 cursor-pointer transition-colors"
                  onClick={() => item.type === 'folder' ? navigateToFolder(item) : null}
                >
                  <td className="p-2.5 flex items-center gap-2.5">
                    {getFileIcon(item)}
                    <span className="truncate">{item.name}</span>
                  </td>
                  <td className="p-2.5 text-muted-foreground text-xs">{formatSize(item.size)}</td>
                  <td className="p-2.5 text-muted-foreground text-xs">
                    {item.lastModified ? new Date(item.lastModified).toLocaleDateString() : '—'}
                  </td>
                  <td className="p-2.5">
                    <Button variant="ghost" size="icon" className="h-7 w-7" onClick={(e) => { e.stopPropagation(); handleDelete(item); }}>
                      <HugeiconsIcon icon={Trash2} className="h-3.5 w-3.5 text-muted-foreground hover:text-destructive"  />
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3">
          {filteredFiles.map(item => (
            <Card
              key={item.path}
              className="cursor-pointer hover:border-accent/50 transition-colors"
              onClick={() => item.type === 'folder' ? navigateToFolder(item) : null}
            >
              <CardContent className="p-3 flex flex-col items-center gap-2 text-center">
                <div className="h-10 w-10 flex items-center justify-center">{getFileIcon(item)}</div>
                <p className="text-xs font-medium truncate w-full">{item.name}</p>
                <p className="text-[10px] text-muted-foreground">{formatSize(item.size)}</p>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Upload Dialog */}
      <Dialog open={uploadDialogOpen} onOpenChange={setUploadDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Upload Files</DialogTitle>
          </DialogHeader>
          <div className="border-2 border-dashed border-border rounded-lg p-8 text-center">
            <HugeiconsIcon icon={Upload} className="h-10 w-10 mx-auto text-muted-foreground mb-3"  />
            <p className="text-sm text-muted-foreground mb-3">Drop files here or click to browse</p>
            <Input type="file" multiple onChange={handleUpload} className="max-w-xs mx-auto" />
          </div>
        </DialogContent>
      </Dialog>

      {/* New Folder Dialog */}
      <Dialog open={newFolderDialogOpen} onOpenChange={setNewFolderDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>New Folder</DialogTitle>
          </DialogHeader>
          <Input placeholder="Folder name" value={newFolderName} onChange={e => setNewFolderName(e.target.value)} onKeyDown={e => e.key === 'Enter' && handleCreateFolder()} autoFocus />
          <DialogFooter>
            <Button variant="outline" onClick={() => setNewFolderDialogOpen(false)}>Cancel</Button>
            <Button onClick={handleCreateFolder} disabled={!newFolderName.trim()}>Create</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
