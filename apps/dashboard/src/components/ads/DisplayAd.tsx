/**
 * DisplayAd — Simple upgrade pill (no sponsorship system)
 * Shows a clean "Upgrade to Enterprise" message for free users.
 * Enterprise users see nothing.
 */
import { HugeiconsIcon } from '@hugeicons/react';
import { ArrowRight01Icon as ArrowRight } from '@hugeicons/core-free-icons';
import { useState, useEffect } from 'react';

interface DisplayAdProps {
  className?: string;
  style?: React.CSSProperties;
  page?: string;
}

export function DisplayAd({ className = '', style }: DisplayAdProps) {
  const [plan, setPlan] = useState<string | null>(null);

  useEffect(() => {
    const tier = localStorage.getItem('genofx:user_tier') || 'free';
    setPlan(tier);
  }, []);

  // Don't show for enterprise users
  if (plan === 'enterprise') return null;
  // Don't show until we know the plan
  if (plan === null) return null;

  return (
    <a
      href="/settings?tab=billing"
      className={`flex items-center justify-center gap-2 px-4 py-2 bg-accent/5 border border-accent/15 rounded-xl hover:bg-accent/10 hover:border-accent/25 transition-all ${className}`}
      style={style}
    >
      <span className="text-xs text-foreground/70">Upgrade to Enterprise</span>
      <span className="text-[10px] text-foreground/80 font-medium">$15/mo</span>
      <HugeiconsIcon icon={ArrowRight} className="h-3 w-3 text-muted-foreground"  />
    </a>
  );
}
