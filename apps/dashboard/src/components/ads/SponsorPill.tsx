/**
 * SponsorPill — Small sponsor bar shown at top of all pages for free users.
 * Format: Sponsored | [icon] | Name — Pitch → 
 * Rotates every 40 seconds.
 */
import { useState, useEffect, useCallback } from 'react';
import { ArrowRight } from 'phosphor-react';

interface AdData {
  id: string;
  icon_url: string;
  name: string;
  pitch: string;
  url: string;
  is_default: boolean;
}

export function SponsorPill({ page = 'dashboard' }: { page?: string }) {
  const [ad, setAd] = useState<AdData | null>(null);

  const fetchAd = useCallback(async () => {
    try {
      const r = await fetch(`/api/ads/current?page=${page}`);
      if (r.ok) setAd(await r.json());
    } catch {}
  }, [page]);

  useEffect(() => {
    fetchAd();
    const interval = setInterval(fetchAd, 40000); // 40s rotation
    return () => clearInterval(interval);
  }, [fetchAd]);

  const handleClick = () => {
    if (!ad) return;
    // Record click
    if (!ad.is_default) {
      fetch('/api/ads/click', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ campaign_id: ad.id }),
      }).catch(() => {});
    }
    window.open(ad.url, '_blank', 'noopener');
  };

  if (!ad) return null;

  // Check if user is enterprise (no ads)
  const tier = localStorage.getItem('genofx:user_tier');
  if (tier === 'enterprise') return null;

  return (
    <div
      onClick={handleClick}
      className="sticky top-0 z-50 flex items-center justify-center gap-3 px-4 py-2 bg-gradient-to-r from-accent/15 via-accent/10 to-accent/15 border-b border-accent/20 cursor-pointer hover:from-accent/20 hover:via-accent/15 hover:to-accent/20 transition-all backdrop-blur-md"
      role="link"
      tabIndex={0}
      style={{ position: '-webkit-sticky' } as any}
    >
      <span className="text-[10px] uppercase  text-muted-foreground font-semibold">Sponsored</span>
      <div className="w-px h-4 bg-accent/20" />
      {ad.icon_url && <img src={ad.icon_url} alt="" className="h-5 w-5 rounded" onError={e => (e.currentTarget.style.display = 'none')} />}
      <span className="text-sm font-semibold text-foreground">{ad.name}</span>
      <span className="text-xs text-muted-foreground">—</span>
      <span className="text-xs text-foreground/80 truncate max-w-[300px]">{ad.pitch}</span>
      <ArrowRight weight="bold" className="h-3.5 w-3.5 text-foreground/80 ml-1" />
    </div>
  );
}
