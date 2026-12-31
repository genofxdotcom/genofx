/**
 * Shared dashboard UI primitives — infrastructure-grade, consistent across every
 * service page (Hosting / Pages / Functions / Database / Storage).
 *
 * Design rules applied (ui-ux-pro-max + kumo-design):
 * - Hairline rings (ring-1 ring-border/60), never border+shadow.
 * - 14px content text; sentence-case headings; font-semibold (never font-semibold).
 * - No letter-tracking. Immediate hover (no color transition).
 * - Related text grouped tightly (gap-1), separated from actions (gap-4/6).
 * - Rows get a 44px min touch target and a quiet hover tint.
 */
import { ReactNode } from 'react';
import { HugeiconsIcon } from '@hugeicons/react';
import type { IconSvgElement } from '@hugeicons/react';
import { Button } from '@/components/ui/button';

// ── PageHeader ───────────────────────────────────────────────────────────────
// Title + optional subtitle on the left, primary action(s) on the right.
export function PageHeader({
  title, subtitle, actions,
}: { title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <div className="grid gap-1 min-w-0">
        <h1 className="text-xl font-semibold text-foreground leading-tight">{title}</h1>
        {subtitle && <p className="text-sm text-muted-foreground">{subtitle}</p>}
      </div>
      {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
    </div>
  );
}

// ── SectionLabel ─────────────────────────────────────────────────────────────
// A small sentence-case section heading above a list/group.
export function SectionLabel({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex items-center justify-between">
      <h2 className="text-sm font-medium text-foreground">{children}</h2>
      {action}
    </div>
  );
}

// ── ResourceList ─────────────────────────────────────────────────────────────
// A single hairline-ringed container that holds ResourceRow children with
// dividers between them. Replaces the ad-hoc bordered <div> lists on each page.
export function ResourceList({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <div className={`overflow-hidden rounded-xl bg-card/20 ring-1 ring-border/60 divide-y divide-border/50 ${className}`}>
      {children}
    </div>
  );
}

// ── ResourceRow ──────────────────────────────────────────────────────────────
// One row: an icon tile, a title + meta, optional trailing status/meta, and a
// trailing actions slot (menu/buttons). The whole row is clickable via onOpen.
export function ResourceRow({
  icon, iconNode, iconClass = 'text-muted-foreground', title, meta, trailing, actions, onOpen, origin,
}: {
  icon?: AnyIcon;
  /** a ready element for the icon (for example a brand icon); takes precedence over icon */
  iconNode?: ReactNode;
  iconClass?: string;
  title: ReactNode;
  meta?: ReactNode;
  trailing?: ReactNode;
  actions?: ReactNode;
  onOpen?: () => void;
  /** the AI-builder project that created this resource (shown as a link chip) */
  origin?: { id: string; name: string } | null;
}) {
  const metaWithOrigin = meta;
  return (
    <div className="group flex items-center gap-3 px-4 min-h-[56px] py-2.5 hover:bg-muted/10">
      {onOpen ? (
        <button onClick={onOpen} className="flex items-center gap-3 flex-1 min-w-0 text-left">
          <RowBody icon={icon} iconNode={iconNode} iconClass={iconClass} title={title} meta={metaWithOrigin} />
        </button>
      ) : (
        <div className="flex items-center gap-3 flex-1 min-w-0">
          <RowBody icon={icon} iconNode={iconNode} iconClass={iconClass} title={title} meta={metaWithOrigin} />
        </div>
      )}
      {trailing && <div className="shrink-0 text-xs text-muted-foreground">{trailing}</div>}
      {actions && <div className="shrink-0">{actions}</div>}
    </div>
  );
}

type AnyIcon = IconSvgElement | ((props: any) => JSX.Element);
function RowBody({ icon, iconNode, iconClass, title, meta }: { icon?: AnyIcon; iconNode?: ReactNode; iconClass?: string; title: ReactNode; meta?: ReactNode }) {
  return (
    <>
      {iconNode ? (
        <span className="h-11 w-11 rounded-xl bg-muted/40 ring-1 ring-border/50 flex items-center justify-center shrink-0">{iconNode}</span>
      ) : icon && (
        <span className="h-8 w-8 rounded-lg bg-muted/40 ring-1 ring-border/50 flex items-center justify-center shrink-0">
          {typeof icon === 'function'
            ? (() => { const I: any = icon; return <I className={`h-4 w-4 ${iconClass}`} />; })()
            : <HugeiconsIcon icon={icon as IconSvgElement} className={`h-4 w-4 ${iconClass}`} />}
        </span>
      )}
      <span className="min-w-0 grid gap-0.5">
        <span className="text-sm font-medium text-foreground truncate">{title}</span>
        {meta && <span className="text-xs text-muted-foreground truncate">{meta}</span>}
      </span>
    </>
  );
}

// ── InfoTile ─────────────────────────────────────────────────────────────────
// A compact labelled value tile used on detail/overview grids.
export function InfoTile({ label, value, mono = false }: { label: string; value: ReactNode; mono?: boolean }) {
  return (
    <div className="rounded-lg bg-card/20 ring-1 ring-border/50 px-3.5 py-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={`text-sm font-medium text-foreground mt-1 truncate ${mono ? 'font-mono text-[0.9em]' : ''}`}>{value}</p>
    </div>
  );
}

// ── DangerZone ───────────────────────────────────────────────────────────────
// Consistent destructive-action block for detail/settings pages.
export function DangerZone({ title = 'Danger zone', description, actionLabel, onAction, icon }: {
  title?: string; description: string; actionLabel: string; onAction: () => void; icon?: IconSvgElement;
}) {
  return (
    <div className="rounded-xl ring-1 ring-destructive/20 bg-destructive/[0.04] px-5 py-4">
      <p className="text-sm font-medium text-foreground">{title}</p>
      <p className="text-xs text-muted-foreground mt-1 mb-3">{description}</p>
      <Button variant="destructive" size="sm" className="gap-1.5" onClick={onAction}>
        {icon && <HugeiconsIcon icon={icon} className="h-3.5 w-3.5" />} {actionLabel}
      </Button>
    </div>
  );
}
