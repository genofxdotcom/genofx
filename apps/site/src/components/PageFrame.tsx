import type { ReactNode } from "react";

/**
 * The page sits on a frame, like the dashboard: the grainy gradient shows at the edges (top, sides, bottom)
 * and the page is a rounded panel inside it. overflow-clip (not hidden) keeps the sticky navbar working.
 */
export function PageFrame({ children }: { children: ReactNode }) {
  return (
    <div className="global-purple-bg min-h-screen p-3 md:p-5">
      <div className="relative min-h-[calc(100vh-24px)] overflow-clip rounded-[8px] bg-background ring-1 ring-border shadow-[0_24px_64px_rgba(0,0,0,0.45)] md:min-h-[calc(100vh-40px)]">
        {children}
      </div>
    </div>
  );
}
