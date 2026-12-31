import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { HugeiconsIcon } from '@hugeicons/react';
import { Alert01Icon as AlertTriangle, HardDriveIcon as HardDrive } from '@hugeicons/core-free-icons';
import { Progress } from '@/components/ui/progress';
import { useStorageUsage } from '@/hooks/useStorageUsage';

function formatGB(bytes: number): string {
  return (bytes / (1024 ** 3)).toFixed(2);
}

function getProgressColor(percentage: number): string {
  if (percentage > 80) return '[&>div]:bg-red-500';
  if (percentage >= 60) return '[&>div]:bg-yellow-500';
  return '[&>div]:bg-green-500';
}

export function StorageUsageCard() {
  const { usedBytes, quotaBytes, percentage, loading, error } = useStorageUsage();

  if (loading) {
    return (
      <Card className="border-border/50">
        <CardHeader className="pb-2 pt-4 px-4">
          <div className="flex items-center gap-2">
            <HugeiconsIcon icon={HardDrive} className="h-4 w-4 text-muted-foreground"  />
            <CardTitle className="text-sm">Storage</CardTitle>
          </div>
        </CardHeader>
        <CardContent className="px-4 pb-4">
          <div className="space-y-3">
            <div className="h-2 w-full bg-muted animate-pulse rounded" />
            <div className="h-3 w-40 bg-muted animate-pulse rounded" />
          </div>
        </CardContent>
      </Card>
    );
  }

  if (error) {
    return (
      <Card className="border-border/50">
        <CardHeader className="pb-2 pt-4 px-4">
          <div className="flex items-center gap-2">
            <HugeiconsIcon icon={HardDrive} className="h-4 w-4 text-muted-foreground"  />
            <CardTitle className="text-sm">Storage</CardTitle>
          </div>
        </CardHeader>
        <CardContent className="px-4 pb-4">
          <p className="text-xs text-muted-foreground">Unable to load storage usage</p>
        </CardContent>
      </Card>
    );
  }

  const isOverQuota = percentage > 100;

  return (
    <Card className="border-border/50">
      <CardHeader className="pb-2 pt-4 px-4">
        <div className="flex items-center gap-2">
          <HugeiconsIcon icon={HardDrive} className="h-4 w-4 text-muted-foreground"  />
          <CardTitle className="text-sm">Storage</CardTitle>
        </div>
      </CardHeader>
      <CardContent className="px-4 pb-4 space-y-3">
        <Progress
          value={Math.min(percentage, 100)}
          className={`h-2 ${getProgressColor(percentage)}`}
        />
        <div className="flex items-center justify-between">
          <span className="text-xs text-muted-foreground">
            {formatGB(usedBytes)} GB / {formatGB(quotaBytes)} GB used ({percentage}%)
          </span>
        </div>
        {isOverQuota && (
          <div className="flex items-center gap-1.5 text-red-500">
            <HugeiconsIcon icon={AlertTriangle} className="h-3.5 w-3.5"  />
            <span className="text-xs font-medium">
              Storage quota exceeded. Delete files or upgrade your plan.
            </span>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
