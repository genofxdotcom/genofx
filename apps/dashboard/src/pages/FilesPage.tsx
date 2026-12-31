/**
 * Files Page
 *
 * Full-page S3 file manager accessible via /files route.
 */
import { FileManager } from '@/components/files/FileManager';

export default function FilesPage() {
  return (
    <div className="flex flex-col h-full w-full">
      <div className="px-6 py-4 border-b border-border/40">
        <h1 className="text-xl font-semibold ">Files</h1>
        <p className="text-sm text-muted-foreground mt-0.5">
          Manage your cloud storage files and folders
        </p>
      </div>
      <div className="flex-1 relative overflow-hidden">
        <FileManager />
      </div>
    </div>
  );
}
