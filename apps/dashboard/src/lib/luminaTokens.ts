/**
 * Lumina Design Tokens
 *
 * Dark aesthetic Tailwind class strings for the Lumina design language.
 * Separate from the general `design-tokens.ts` — this module provides
 * Lumina-specific gradients, borders, surfaces, and progress colors.
 */

export const LUMINA = {
  // Gradients
  cardGradient: 'bg-gradient-to-br from-muted/40 via-background to-background',
  heroGradient: 'bg-gradient-to-b from-muted/30 to-background',
  accentGradient: 'bg-gradient-to-r from-foreground/80 to-foreground/50',

  // Borders (no white borders — subtle opacity only)
  cardBorder: 'border border-white/5',
  subtleBorder: 'border border-border/50',
  focusRing: 'ring-2 ring-ring/50 ring-offset-2 ring-offset-background',

  // Surfaces
  cardSurface: 'bg-card/50 backdrop-blur-sm',
  elevatedSurface: 'bg-card/80 backdrop-blur-md shadow-lg shadow-black/10',

  // Progress bar colors
  progressNormal: 'bg-gradient-to-r from-foreground/80 to-foreground/50',
  progressWarning: 'bg-gradient-to-r from-amber-500 to-amber-400',
  progressDanger: 'bg-gradient-to-r from-red-500 to-red-400',

  // Typography
  monoNums: 'tabular-nums',
} as const;

/**
 * Returns the appropriate progress bar color class based on usage percentage.
 *
 * - < 80%: normal (accent gradient)
 * - 80–95%: warning (amber gradient)
 * - >= 95%: danger (red gradient)
 */
export function getProgressColor(percentage: number): string {
  if (percentage >= 95) return LUMINA.progressDanger;
  if (percentage >= 80) return LUMINA.progressWarning;
  return LUMINA.progressNormal;
}
