# GenofX design system

The single source of truth for the visual design of the dashboard (`apps/dashboard`) and the landing site (`apps/site`).

Reference: the design system documented in manixh (https://github.com/ig-imanish/manixh, commit
0267467b333146d289dc05248887d5a8e4fb07f9, MIT License, copyright Manish Kumar). The palette, type scale, radii,
spacing and motion values below are taken from that specification and adapted for a product interface.

## Identity

Developer infrastructure, quiet and exact. Near-black surfaces, one hairline border per container, white
text for what matters, muted grey for everything else, and monospace for code, commands and metadata.
The GenofX purple is the logo and the focus accent. Status colours (green, amber, red) carry meaning only.

## Colour

### Surfaces (dark, the primary theme)
| Token | Hex | Role |
|---|---|---|
| `background` | `#0b0d0e` | page canvas |
| `card` | `#1a1b1c` | cards, buttons, panels |
| `popover` | `#232326` | menus, tooltips, dialogs |
| `secondary` / `muted` | `#151515` | inset areas, code blocks |
| `border` / `input` | `#444444` | every hairline and field edge |
| `ring` | `#ffffff` | focus ring |

### Text
| Token | Hex | Role |
|---|---|---|
| `foreground` | `#ffffff` | headings, names, active states |
| `muted-foreground` | `#999999` | body text, descriptions, meta |
| secondary text | `#b3b3b3` | long body copy (use `text-[#b3b3b3]` in landing copy) |

### Brand and status
| Token | Hex | Role |
|---|---|---|
| `brand` | `#6e1af4` | logo, focus accent, selected chart series |
| `brand-text` | `#a497f7` (dark) / `#6e1af4` (light) | brand-coloured text |
| `success` | `#22c55e` | running, passed, deployed |
| `warning` | `#fbbf24` | needs attention, pending |
| `destructive` | `#ef4444` | errors and destructive actions |
| `cosmic` | `#ff2d55` | failure states only |
| `info` | `#3b82f6` | links in notices, building |

### Light theme (derived, not in the reference)
The reference is dark-only. The light theme keeps the same roles with inverted neutrals:
canvas `#f5f5f4`, cards `#ffffff`, border `#d4d4d2`, text `#0b0d0e`, muted `#555555`. Review it on real screens before relying on it.

## Typography
- UI font: Figtree (400, 500, 600, 700). Monospace: JetBrains Mono (400, 600). Both are self-hosted through `@fontsource`.
- Root size is 14px. Content text is 14px (`text-sm`). Nothing is set below 12px.
- Headings use weight 600. The landing hero uses 700 (the reference does the same).
- Section eyebrows and metadata use JetBrains Mono at 14px.
- Headings are sentence case. Product names keep their own capitalisation.

## Spacing and layout
- Landing frame: 1080px wide, 20px side padding on mobile, 32px on desktop.
- Long-form text (docs, blog, legal): 700px maximum (the reference container).
- Dashboard pages: full width with 24px padding.
- Section rhythm: 64px between landing sections.

## Radius
| Token | Value | Use |
|---|---|---|
| `sm` | 2px | small controls |
| `md` | 3px | tags |
| `lg` | 4px | buttons, cards, inputs (default) |
| `xl` / `2xl` | 6px | dashboard panels |
| `3xl` | 8px | large media |
| `full` | 50% | dots, avatars |

## Elevation
Two shadows only. `shadow-sm`: `0 4px 16px rgba(0,0,0,0.1)` for buttons. `shadow-lg`: `0 8px 32px rgba(0,0,0,0.1)` for popovers and dialogs. Cards have no shadow; their border is the edge.

## Components
- **Button, primary:** surface fill, white text, hairline border; hover border `#888`. One primary action per view.
- **Button, ghost:** no fill, muted text; hover white.
- **Card:** `card` fill, `border` hairline, `lg` radius, hover border `#888`.
- **Pill:** mono text, full radius, hairline border.
- **Input:** `background` fill, `input` border, 36px high, focus ring white.
- **Table and list rows:** 48px rows on desktop, hairline between rows, status as a dot plus a word.
- **Dialog:** `popover` fill, `lg` radius, title, description, footer with the cancel action left and the confirm action right.
- **Sidebar:** `background` canvas, active item with a 2px brand bar and an `accent` fill.
- **Navbar:** sticky, `rgba(11,13,14,0.6)` with a 12px backdrop blur, 64px high.

## Motion
- 150ms for hover and focus, 200ms for colour, 300ms for borders and transforms.
- Only `transform` and `opacity` are animated. No looping decoration, no animated gradients, no bounce.
- `prefers-reduced-motion` removes transforms and keeps only fades under 100ms.

## Iconography
Hugeicons across the dashboard and site. One size per context: 16px in controls and rows, 20px in headings, 24px in empty states. Icon-only buttons always have an accessible name.

## Accessibility (WCAG 2.2 AA)
- Body text 4.5:1, UI and large text 3:1. The contrast check is `scripts/contrast-check.py` (run it after changing a colour).
- Every control has a visible focus ring. Escape closes overlays and returns focus.
- Status is never colour alone: pair the dot with a word.

## Removed from the previous design
- Decorative effects on the landing page: WebGL horizon, depth layers, particle fields, electric borders, mascots, marquees and glowing gradients.
- The page-wide random gradient background in the dashboard.
- Per-service colour tiles in the sidebar.
- The rule against `font-bold` and letter-spacing changes (the reference uses 700 for the hero and tight tracking for display type).

## Decisions still open
1. Keep the purple as the only accent, or add the reference's green as the primary accent for status actions.
2. Whether the light theme ships at all, or the product is dark-only like the reference.
