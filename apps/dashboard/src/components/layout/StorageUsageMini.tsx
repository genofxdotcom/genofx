import { Progress } from '@/components/ui/progress';
import { HugeiconsIcon } from '@hugeicons/react';
import { HardDriveIcon as HardDrive } from '@hugeicons/core-free-icons';
import { useStorageUsage } from '@/hooks/useStorageUsage';

function formatGBShort(bytes: number): string {
  const gb = bytes / (1024 ** 3);
  if (gb >= 10) return `${Math.round(gb)} GB`;
  return `${gb.toFixed(1)} GB`;
}

function getProgressColor(percentage: number): string {
  if (percentage > 80) return '[&>div]:bg-red-500';
  if (percentage >= 60) return '[&>div]:bg-yellow-500';
  return '[&>div]:bg-green-500';
}

export function StorageUsageMini() {
  const { usedBytes, quotaBytes, percentage, loading } = useStorageUsage();

  if (loading) {
    return (
      <div className="w-full max-w-[200px] px-2 py-1.5">
        <div className="h-3 w-24 bg-muted animate-pulse rounded" />
      </div>
    );
  }

  return (
    <div className="w-full max-w-[200px] px-2 py-1.5 space-y-1">
      <div className="flex items-center gap-1.5">
        <HugeiconsIcon icon={HardDrive} className="h-3 w-3 text-muted-foreground flex-shrink-0"  />
        <span className="text-[11px] text-muted-foreground truncate">
          {formatGBShort(usedBytes)} / {formatGBShort(quotaBytes)}
        </span>
      </div>
      <Progress
        value={Math.min(percentage, 100)}
        className={`h-1 ${getProgressColor(percentage)}`}
      />
    </div>
  );
}
