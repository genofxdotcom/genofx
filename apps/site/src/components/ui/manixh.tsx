/**
 * Shared landing primitives in the manixh style (see DESIGN.md, section "Landing"):
 * near-black canvas, 1px #444 hairline cards, Figtree UI text, JetBrains Mono for code and meta.
 */
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export const GITHUB_URL = "https://github.com/genofxdotcom/genofx";
export const CONTRIBUTE_URL = `${GITHUB_URL}/blob/main/CONTRIBUTING.md`;

/** Section container: 1080px frame for landing sections. Long-form text uses max-w-[700px]. */
export function Section({ id, className, children }: { id?: string; className?: string; children: ReactNode }) {
  return (
    <section id={id} className={cn("mx-auto w-full max-w-[1080px] px-5 md:px-8 py-16 scroll-mt-24", className)}>
      {children}
    </section>
  );
}

export function SectionTitle({ eyebrow, title, children }: { eyebrow?: string; title: string; children?: ReactNode }) {
  return (
    <header className="mb-10 max-w-[700px]">
      {eyebrow && <p className="mb-3 font-mono text-sm text-muted-foreground">{eyebrow}</p>}
      <h2 className="text-[28px] md:text-[36px] font-semibold leading-tight text-foreground">{title}</h2>
      {children && <p className="mt-4 text-base leading-relaxed text-muted-foreground">{children}</p>}
    </header>
  );
}

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn("rounded-[4px] border border-border bg-card p-6 transition-colors duration-300 hover:border-[#888]", className)}>{children}</div>;
}

/** Primary action: surface fill, white text, hairline border (the manixh button). */
export function ButtonPrimary({ href, children, className }: { href: string; children: ReactNode; className?: string }) {
  return (
    <a href={href} className={cn("inline-flex items-center justify-center gap-2 rounded-[4px] border border-border bg-card px-5 py-2.5 text-sm font-medium text-foreground transition-all duration-300 hover:border-[#888] hover:bg-[#1a1b1cc7]", className)}>
      {children}
    </a>
  );
}

/** Secondary action: transparent, muted text. */
export function ButtonGhost({ href, children, className }: { href: string; children: ReactNode; className?: string }) {
  return (
    <a href={href} className={cn("inline-flex items-center justify-center gap-2 rounded-[4px] px-4 py-2.5 text-sm text-muted-foreground transition-colors duration-200 hover:text-foreground", className)}>
      {children}
    </a>
  );
}

/** Small pill for tags and status. */
export function Pill({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cn("inline-flex items-center rounded-full border border-border bg-card px-3 py-1 font-mono text-xs text-muted-foreground", className)}>{children}</span>;
}
