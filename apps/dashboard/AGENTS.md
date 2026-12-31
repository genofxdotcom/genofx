# Agent instructions: GenofX dashboard (frontend)

These rules apply to every agent that changes UI in this repo.

## Before any UI change
1. Read `../../docs/DESIGN.md`. It is the source of truth for tokens, type, spacing, radius, motion and accessibility.
2. Read `skills/ui-design/SKILL.md` when a change touches layout, a page composition, or a new component.
3. Check the current behaviour in the code. Do not trust old screenshots.

## Rules
- Use semantic tokens (`bg-card`, `text-muted-foreground`, `border-border`, `bg-primary`). No hex values in
  components. If a colour is missing, add a token in `src/index.css` for both modes.
- Reuse components in `src/components/ui/`. Refactor them when they are wrong. Do not create a second button,
  dialog, table or card.
- Content text 14px. No `font-bold`. No `tracking-*`. Sentence-case headings.
- One radius scale and two shadows (see ../../docs/DESIGN.md sections 5 and 2).
- Preserve behaviour: routes, API calls, auth, permissions, data models, business logic. Never add mock data to
  fill a page. Never remove a feature to simplify a screen.
- Every new interactive control has a visible focus state, an accessible name, and a 44px touch target on mobile.
- Respect `prefers-reduced-motion`.
- No emoji as icons. Hugeicons only.

## Verification before you finish
- Check the page in light and dark themes.
- Check at 1440 px, 1024 px, 768 px and 390 px wide.
- `npm run lint:hooks` passes. `npx tsc --noEmit -p tsconfig.tmpcheck.json` shows no new errors.
- Say which checks you ran and which you could not. A visual result you did not see is not verified.

## Do not
- Add a design system, a component library, or a CSS framework beside the existing ones.
- Make every page a grid of identical cards.
- Add gradients, glass effects, glowing borders or decorative blobs to product screens.
- Use purple for everything. Brand purple is for emphasis, focus, and the one primary highlight per view.
