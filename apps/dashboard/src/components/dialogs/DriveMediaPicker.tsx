/**
 * Drive Media Picker Component
 * Allows selection of images from the centralized Drive with folder navigation
 * Used for frame icons and banners
 */

import { HugeiconsIcon } from '@hugeicons/react';
import { ArrowRight02Icon as ChevronRight, Folder01Icon as Folder, Home01Icon as Home, Image02Icon as ImageIcon } from '@hugeicons/core-free-icons';
import React, { useState, useEffect } from 'react';
import { Loader2 } from "@/components/ui/loader2";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';

export interface DriveMediaFile {
  key: string;
  name: string;
  url: string;
  type: 'icon' | 'banner' | 'component';
  lastModified: string;
  isFolder?: boolean;
  id?: string;
}

interface DriveMediaPickerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSelect: (file: DriveMediaFile) => void;
  mediaType?: 'icon' | 'banner' | 'component';
  workspaceId?: string;
}

export const DriveMediaPicker: React.FC<DriveMediaPickerProps> = ({
  open,
  onOpenChange,
  onSelect,
  mediaType = 'icon',
  workspaceId,
}) => {
  const [files, setFiles] = useState<DriveMediaFile[]>([]);
  const [filteredFiles, setFilteredFiles] = useState<DriveMediaFile[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedFile, setSelectedFile] = useState<DriveMediaFile | null>(null);
  const [currentFolderId, setCurrentFolderId] = useState<string | null>(null);
  const [breadcrumbs, setBreadcrumbs] = useState<{ id: string | null; name: string }[]>([
    { id: null, name: 'Home' }
  ]);

  // Fetch files from current folder
  useEffect(() => {
    if (open && workspaceId) {
      fetchDriveFiles();
    }
  }, [open, workspaceId, currentFolderId]);

  // Filter files by search term and type
  useEffect(() => {
    let filtered = files;

    // Filter by media type if specified (exclude folders from type filtering)
    if (mediaType && !searchTerm) {
      filtered = filtered.filter((f) => f.isFolder || f.type === mediaType);
    }

    // Filter by search term
    if (searchTerm) {
      filtered = filtered.filter((f) =>
        f.name.toLowerCase().includes(searchTerm.toLowerCase())
      );
    }

    setFilteredFiles(filtered);
  }, [files, searchTerm, mediaType]);

  const fetchDriveFiles = async () => {
    try {
      setLoading(true);

      // Call backend to list files from Drive
      const folderId = currentFolderId ? `&folderId=${currentFolderId}` : '';
      const response = await fetch(`/api/drive/list?workspaceId=${workspaceId}${folderId}`, {
        headers: {
          Authorization: `Bearer ${localStorage.getItem('genofx:token')}`,
        },
      });

      if (!response.ok) {
        throw new Error(`Failed to fetch files: ${response.statusText}`);
      }

      const data = await response.json();
      
      // Map drive items to DriveMediaFile format
      const mappedFiles: DriveMediaFile[] = (data.items || []).map((item: any) => ({
        key: item.key || item.id,
        name: item.name,
        url: item.url || '',
        type: item.type || 'component',
        lastModified: item.uploaded_at || item.created_at || new Date().toISOString(),
        isFolder: item.is_folder || false,
        id: item.id
      }));

      setFiles(mappedFiles);
    } catch (error) {
      console.error('Error fetching drive files:', error);
      toast.error('Failed to load drive files');
      setFiles([]);
    } finally {
      setLoading(false);
    }
  };

  const handleFolderClick = (folder: DriveMediaFile) => {
    if (folder.isFolder && folder.id) {
      setCurrentFolderId(folder.id);
      setBreadcrumbs([...breadcrumbs, { id: folder.id, name: folder.name }]);
      setSelectedFile(null);
    }
  };

  const handleBreadcrumbClick = (index: number) => {
    const newBreadcrumbs = breadcrumbs.slice(0, index + 1);
    setBreadcrumbs(newBreadcrumbs);
    setCurrentFolderId(newBreadcrumbs[newBreadcrumbs.length - 1].id);
    setSelectedFile(null);
  };

  const handleSelect = () => {
    if (selectedFile) {
      onSelect(selectedFile);
      onOpenChange(false);
      setSelectedFile(null);
      setSearchTerm('');
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-full max-w-3xl z-[60]">
        <DialogHeader>
          <DialogTitle>
            Select {mediaType === 'icon' ? 'Icon' : mediaType === 'banner' ? 'Banner' : 'Media'} from Drive
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          {/* Breadcrumb Navigation */}
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            {breadcrumbs.map((crumb, index) => (
              <div key={index} className="flex items-center gap-2">
                {index > 0 && <HugeiconsIcon icon={ChevronRight} className="h-4 w-4"  />}
                <button
                  onClick={() => handleBreadcrumbClick(index)}
                  className={cn(
                    "hover:text-foreground transition-colors",
                    index === breadcrumbs.length - 1 && "text-foreground font-medium"
                  )}
                >
                  {index === 0 ? <HugeiconsIcon icon={Home} className="h-4 w-4"  /> : crumb.name}
                </button>
              </div>
            ))}
          </div>

          {/* Search Input */}
          <Input
            placeholder="Search files..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full"
          />

          {/* Files Grid */}
          <div className="max-h-[400px] overflow-y-auto">
            {loading ? (
              <div className="flex items-center justify-center py-8">
                <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
              </div>
            ) : filteredFiles.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-8 text-center">
                <HugeiconsIcon icon={ImageIcon} className="h-8 w-8 text-muted-foreground mb-2"  />
                <p className="text-sm text-muted-foreground">
                  {files.length === 0 ? 'No files in this folder' : 'No matching files'}
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-5 gap-3">
                {filteredFiles.map((file) => (
                  <button
                    key={file.key || file.id}
                    onClick={() => file.isFolder ? handleFolderClick(file) : setSelectedFile(file)}
                    onDoubleClick={() => {
                      if (file.isFolder) {
                        handleFolderClick(file);
                      } else {
                        setSelectedFile(file);
                        handleSelect();
                      }
                    }}
                    className={cn(
                      "relative group overflow-hidden rounded-lg border-2 transition-all",
                      !file.isFolder && selectedFile?.key === file.key
                        ? 'border-primary ring-2 ring-primary/20'
                        : 'border-transparent hover:border-muted-foreground/30'
                    )}
                  >
                    {/* Folder or Image Preview */}
                    <div className="aspect-square bg-muted/50 overflow-hidden flex items-center justify-center">
                      {file.isFolder ? (
                        <HugeiconsIcon icon={Folder} className="h-12 w-12 text-primary"  />
                      ) : (
                        <img
                          src={file.url}
                          alt={file.name}
                          className="w-full h-full object-cover"
                          onError={(e) => {
                            (e.target as HTMLImageElement).src =
                              'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="100" height="100"%3E%3Crect fill="%23f0f0f0" width="100" height="100"/%3E%3C/svg%3E';
                          }}
                        />
                      )}
                    </div>

                    {/* Filename Tooltip on Hover */}
                    <div className="absolute bottom-0 left-0 right-0 bg-black/70 text-white text-xs p-1.5 opacity-0 group-hover:opacity-100 transition-opacity truncate text-center">
                      {file.name}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Selected File Info */}
          {selectedFile && !selectedFile.isFolder && (
            <div className="p-3 bg-primary/10 border border-primary/20 rounded-md">
              <p className="text-sm font-medium">Selected: {selectedFile.name}</p>
              <p className="text-xs text-muted-foreground mt-1">
                Modified: {new Date(selectedFile.lastModified).toLocaleDateString()}
              </p>
            </div>
          )}

          {/* Action Buttons */}
          <div className="flex gap-2 justify-end">
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button onClick={handleSelect} disabled={!selectedFile || selectedFile.isFolder} variant="default">
              Select
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};

