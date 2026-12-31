import { Button } from "@/components/ui/button";
import { HugeiconsIcon } from "@hugeicons/react";

/**
 * EmptyState — consistent, theme-driven empty state for every service page.
 * Hairline ring, sentence-case title, 14px text, semantic tokens (no raw white/*).
 */
export default function EmptyState({
  icon,
  title,
  description,
  actionLabel,
  onAction,
  secondaryLabel,
  onSecondary,
}: {
  icon: any;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
  secondaryLabel?: string;
  onSecondary?: () => void;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl ring-1 ring-border/60 bg-card/20 px-6 py-12 text-center">
      <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-muted/40 ring-1 ring-border/50">
        <HugeiconsIcon icon={icon} className="h-6 w-6 text-muted-foreground" />
      </div>
      <h3 className="text-sm font-semibold text-foreground">{title}</h3>
      <p className="mt-1 mb-5 max-w-sm text-sm text-muted-foreground">{description}</p>
      {(actionLabel && onAction) && (
        <div className="flex items-center gap-2">
          <Button size="sm" onClick={onAction}>{actionLabel}</Button>
          {secondaryLabel && onSecondary && (
            <Button variant="ghost" size="sm" onClick={onSecondary}>{secondaryLabel}</Button>
          )}
        </div>
      )}
    </div>
  );
}
