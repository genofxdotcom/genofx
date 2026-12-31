import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { HugeiconsIcon } from '@hugeicons/react';
import { UserIcon as User } from '@hugeicons/core-free-icons';
import { Button } from '@/components/ui/button';

interface AuthRequiredDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  actionLabel: string;
  returnTo: string;
}

export function AuthRequiredDialog({ open, onOpenChange, actionLabel, returnTo }: AuthRequiredDialogProps) {
  const base = 'https://dash.genofx.com/auth';
  const ret = encodeURIComponent(returnTo || '/');
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <div className="flex items-center gap-2 mb-1">
            <HugeiconsIcon icon={User} className="h-5 w-5 text-accent" />
            <DialogTitle>Sign in to continue</DialogTitle>
          </div>
          <DialogDescription>
            You need an account to {actionLabel.toLowerCase()}. It's free to get started.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="flex gap-2 sm:justify-end">
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
          <a
            href={`${base}/login?returnTo=${ret}`}
            className="inline-flex items-center justify-center rounded-md text-sm font-medium px-4 py-2 border border-border hover:bg-muted transition-colors"
          >
            Sign in
          </a>
          <a
            href={`${base}/signup?returnTo=${ret}`}
            className="inline-flex items-center justify-center rounded-md text-sm font-medium px-4 py-2 bg-white hover:bg-white/90 text-black transition-colors"
          >
            Create account
          </a>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
