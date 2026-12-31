import { useState, type ReactNode } from 'react';
import { HugeiconsIcon } from '@hugeicons/react';
import { Globe02Icon, CodeIcon } from '@hugeicons/core-free-icons';

/**
 * A resource's own favicon (stored when it was deployed or built). When it has none, or the image fails, the
 * default shows: a globe for a site, the "< >" code mark for a function or Worker, or the fallback node you pass
 * (for example the Docker or GitHub mark for a hosted app).
 * Sizes: sm (list rows before), lg (list rows now), xl (detail page header).
 */
const BOX = { sm: 'h-5 w-5', lg: 'h-7 w-7', xl: 'h-10 w-10' } as const;

export function SiteFavicon({
  src, fallback, size = 'lg', fallbackNode,
}: { src?: string | null; fallback: 'site' | 'code'; size?: keyof typeof BOX; fallbackNode?: ReactNode }) {
  const [broken, setBroken] = useState(false);
  if (src && !broken) {
    return <img src={src} alt="" className={`${BOX[size]} rounded-md object-contain`} onError={() => setBroken(true)} />;
  }
  if (fallbackNode) return <>{fallbackNode}</>;
  return <HugeiconsIcon icon={fallback === 'code' ? CodeIcon : Globe02Icon} className={`${BOX[size]} text-muted-foreground`} />;
}
