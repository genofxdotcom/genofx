/**
 * InfiniteScroll Component
 * Lazy loads content as user scrolls to bottom
 */

import { HugeiconsIcon } from '@hugeicons/react';
import { Loading03Icon as Loader2 } from '@hugeicons/core-free-icons';
import React, { useEffect, useRef, useCallback } from 'react';

export interface InfiniteScrollProps<T> {
  items: T[];
  onLoadMore: () => Promise<void>;
  isLoading: boolean;
  hasMore: boolean;
  children: (item: T, index: number) => React.ReactNode;
  threshold?: number;
  className?: string;
  loadingComponent?: React.ReactNode;
  endComponent?: React.ReactNode;
}

export function InfiniteScroll<T>({
  items,
  onLoadMore,
  isLoading,
  hasMore,
  children,
  threshold = 500,
  className = '',
  loadingComponent,
  endComponent
}: InfiniteScrollProps<T>) {
  const observerTarget = useRef<HTMLDivElement>(null);
  const isLoadingRef = useRef(false);

  const handleIntersection = useCallback(
    (entries: IntersectionObserverEntry[]) => {
      const [entry] = entries;

      if (
        entry.isIntersecting &&
        hasMore &&
        !isLoading &&
        !isLoadingRef.current
      ) {
        isLoadingRef.current = true;
        onLoadMore().finally(() => {
          isLoadingRef.current = false;
        });
      }
    },
    [hasMore, isLoading, onLoadMore]
  );

  useEffect(() => {
    const observer = new IntersectionObserver(handleIntersection, {
      rootMargin: `${threshold}px`
    });

    if (observerTarget.current) {
      observer.observe(observerTarget.current);
    }

    return () => {
      observer.disconnect();
    };
  }, [handleIntersection, threshold]);

  return (
    <div className={className}>
      {items.map((item, index) => (
        <React.Fragment key={index}>
          {children(item, index)}
        </React.Fragment>
      ))}

      {isLoading && (
        loadingComponent || (
          <div className="flex justify-center py-8">
            <HugeiconsIcon icon={Loader2} className="w-6 h-6 animate-spin text-muted-foreground"  />
          </div>
        )
      )}

      {!hasMore && items.length > 0 && (
        endComponent || (
          <div className="text-center py-8 text-muted-foreground">
            No more items to load
          </div>
        )
      )}

      <div ref={observerTarget} className="h-1" />
    </div>
  );
}
