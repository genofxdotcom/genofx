---
name: ui-design
description: Design critique and build guidance for the GenofX dashboard. Use when designing or reviewing a page, a component, a layout, or an empty, loading or error state. Thinks like a product designer first, then a frontend engineer.
---

# UI design for GenofX

Work in this order. Do not start with code.

## 1. Understand the page
- What is the user trying to do in the first ten seconds?
- What is the one primary task on this screen?
- What data is exact (must be read), and what is context (can be scanned)?
- What state changes it: loading, empty, error, running, destructive?

## 2. Compose before styling
Sketch two or three compositions in words before choosing one:
- Dense resource list with a summary rail.
- Wide analytics with one dominant metric.
- Focused form with a live summary on the side.
- Split workspace (editor and output).

Pick the one that makes the primary task the strongest thing on the screen. Say why in one sentence.

## 3. Hierarchy
- One heading, one primary action, one dominant number or object per view.
- Contrast does the sorting: strong text for what matters, muted for metadata.
- Surfaces express depth: canvas, surface, raised. Not borders stacked on borders.
- Whitespace groups things. If two things need a divider, they probably belong apart.

## 4. Variation with purpose
Consistency is shared tokens and components. It is not identical looks.
- A high-priority metric may sit on the dark feature surface. A routine metric stays neutral.
- A chart can sit on the page with no card when the page is the chart.
- A SQL console is a workspace, not a form.
A variation is good only if it helps the task. Explain it.

## 5. Data
- Pick the chart for the question: trend (line), comparison (bar), part of whole with three parts or fewer
  (donut), quota (progress), metric context (sparkline).
- Units, time range, and formatting on every number.
- Zero is zero. Missing is "no data yet", with the reason.

## 6. States
Design all of these, not just the happy path:
- Loading: skeleton of the real layout, never a spinner in the middle of nothing.
- Empty: what this is, the one action to start, and where to learn more.
- Error: what failed, what the user can do now, a retry, and a route to support.
- Destructive: name the thing, say what is lost, type to confirm when data is lost.

## 7. Dark mode is a second design
Pick surfaces from the ladder (canvas, surface, raised, inset). Check contrast for every text colour on
every surface. Brand purple needs a lighter tint on dark. Never invert a light design.

## 8. Anti-slop check
Before you accept a design, answer:
1. Would a user recognise this as GenofX without the logo?
2. Is there a single clear primary task?
3. Does every card earn its place? Remove the ones that do not.
4. Are colours used with a reason?
5. Does it fit the rest of the product, or does it look like a different team built it?
6. Does it still work in dark mode and at 390 px?
7. Is anything competing with the primary task?
If two or more answers are bad, redesign the composition. Do not polish a weak one.

## 9. Before and after
When you change a page, describe the before in one line (what the user saw first) and the after in one line.
If the "after" is not clearly better at the first glance, keep working.

## Quality checklist
- [ ] One primary task is obvious in the first glance.
- [ ] Hierarchy is readable at a squint.
- [ ] Only semantic tokens. No raw hex.
- [ ] 14px content text. Sentence-case headings. No `font-bold`, no `tracking`.
- [ ] Focus rings, labels, 44px targets on mobile.
- [ ] Light and dark checked. 1440, 1024, 768, 390 checked.
- [ ] Loading, empty, error and destructive states designed.
- [ ] No gradient, glow, blob or emoji in product UI.
- [ ] Existing behaviour unchanged.

## Creative latitude
These rules keep the product coherent. They do not forbid a good idea. If a different composition makes a
page clearer or more memorable, propose it, explain the reasoning, and implement it using the tokens.
