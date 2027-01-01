import type { ReactNode } from "react";

/**
 * A 2.5D stage: children sit on depth planes inside one perspective space.
 * Tilt applies from md up; mobile stays flat so the content reads at full width.
 */
export function SpatialStage({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <div className={`relative [perspective:1600px] ${className}`}>
      <div className="relative mx-auto h-full w-full [transform-style:preserve-3d] md:[transform:rotateX(14deg)_rotateY(-16deg)_rotateZ(2deg)]">
        {children}
      </div>
    </div>
  );
}

/** One plane of the stage. Higher z sits closer to the viewer. */
export function DepthPlane({ z, className = "", children }: { z: number; className?: string; children: ReactNode }) {
  return (
    <div className={`absolute [transform-style:preserve-3d] ${className}`} style={{ transform: `translateZ(${z}px)` }}>
      {children}
    </div>
  );
}

/** A window fragment of the real product: hairline chrome, no glass, a soft edge. */
export function InterfaceFragment({ title, children, className = "" }: { title: string; children: ReactNode; className?: string }) {
  return (
    <div className={`overflow-hidden rounded-[6px] border border-[#2a2a2e] bg-[#111114] shadow-[0_30px_60px_-20px_rgba(0,0,0,0.8)] ${className}`}>
      <div className="flex h-9 items-center gap-2 border-b border-[#2a2a2e] bg-[#17171b] px-3">
        <span className="h-2 w-2 rounded-full bg-[#3a3a40]" aria-hidden />
        <span className="h-2 w-2 rounded-full bg-[#3a3a40]" aria-hidden />
        <span className="ml-2 font-mono text-xs text-[#8a8a93]">{title}</span>
      </div>
      {children}
    </div>
  );
}
