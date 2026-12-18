# CZFinance design system (synced)

Captured read-only from the project's own sources. Every value below was found in a file; nothing is
invented. Where a value is theme-dependent, both themes are recorded.

Sources read:

| Source | What it owns |
| --- | --- |
| `node_modules/.pnpm/@cozardev+tokens@0.1.1/node_modules/@cozardev/tokens/tokens.css` | The palette (both themes), the semantic shadcn aliases, the type scale, spacing, radius, cut, motion, `color-scheme`, reduced-motion stop |
| `node_modules/.pnpm/@cozardev+tokens@0.1.1/node_modules/@cozardev/tokens/DESIGN.md` | The package's own rationale for those tokens (named the source of truth by the app) |
| `apps/web/src/styles.css` | The money colors, the Tailwind mapping, the `@utility` type helpers, `container-page`, `btn-cut`, `link-draw`, landing keyframes, the base layer (grain, focus ring) |
| `DESIGN.md` (repository root) | How the app uses the tokens: color roles, typography roles, layout, the shell, motion policy, accessibility |

The package is the source of truth for token **values**. `DESIGN.md` is the source of truth for
token **usage**. A value the package owns changes in the package repository, then is bumped here
(`DESIGN.md`, "A token change, new or edited, follows one path").

## Colors — base layer

Raw values. Components never read these directly; they read the semantic layer.
Source: `@cozardev/tokens/tokens.css`.

| Token | Light | Dark | Usage |
| --- | --- | --- | --- |
| `--canvas` | `#faf9f6` | `#0a0a0a` | Page, bars, menu |
| `--raised` | `#ffffff` | `#111111` | Dialogs, the auth panel |
| `--surface` | `#f0efea` | `#181818` | Filled inputs, skeletons, hover backgrounds |
| `--ink` | `#1b1b16` | `#f0f0ec` | Amounts, titles, active links, the primary button |
| `--soft` | `#3f3f38` | `#c6c6c0` | Secondary amounts, tags |
| `--muted-ink` | `#66665e` | `#9d9d98` | Labels, metadata, dates (surfaced as `muted-foreground`) |
| `--faint` | `#a5a49c` | `#5c5c58` | Decorative only: `/` separators, row indices, arrows at rest. Never text a person must read |
| `--line` | `#e5e3dc` | `#272727` | Hairlines between rows |
| `--line-strong` | `#cdcac1` | `#3a3a3a` | Chip and outline-button borders |
| `--line-control` | `#8f8b80` | `#616160` | The boundary of a form control; the only line held to WCAG 1.4.11 (3.23:1 on canvas) |
| `--destructive` | `#c0392f` | `#f2726b` | Errors only. Never for an expense |
| `--signal` | `#3f5170` | `#a3b3d1` | Slate from the cozar mark: the section LED, the active tab mark, focus, hover of the primary button |

Dark is written twice in the package, once under `@media (prefers-color-scheme: dark)` on
`:root:not([data-theme='light'])` and once under `html[data-theme='dark']`, so an explicit choice
beats the system and the system beats nothing. `color-scheme` rides along (`light`, `dark`).

## Colors — money (the app's own)

Source: `apps/web/src/styles.css:12-16`. The system knows nothing of money, so these two live here.

| Token | Value | Usage |
| --- | --- | --- |
| `--income` | `light-dark(#1c7f52, #6fd09c)` | Income amounts only, with a `+` |
| `--expense` | `var(--ink)` | Expense amounts, with a `−` (U+2212). An expense is normal, not alarming |

## Colors — semantic layer

shadcn's names, so its primitives work unwrapped. Source: `@cozardev/tokens/tokens.css`.

| Token | Reads |
| --- | --- |
| `--background` | `var(--canvas)` |
| `--foreground` | `var(--ink)` |
| `--card` / `--popover` | `var(--raised)` |
| `--card-foreground` / `--popover-foreground` | `var(--ink)` |
| `--primary` | `var(--ink)` |
| `--primary-foreground` | `var(--canvas)` |
| `--secondary` / `--muted` / `--accent` | `var(--surface)` |
| `--secondary-foreground` / `--accent-foreground` | `var(--ink)` |
| `--muted-foreground` | `var(--muted-ink)` |
| `--border` | `var(--line)` |
| `--input` | `var(--line-control)` |
| `--ring` | `var(--signal)` |
| `--sidebar` | `var(--canvas)` |
| `--sidebar-foreground` / `--sidebar-primary` | `var(--ink)` |
| `--sidebar-primary-foreground` | `var(--canvas)` |
| `--sidebar-accent` | `var(--surface)` |
| `--sidebar-accent-foreground` | `var(--ink)` |
| `--sidebar-border` | `var(--line)` |
| `--sidebar-ring` | `var(--signal)` |

The Tailwind mapping of every one of these to `--color-*` is `apps/web/src/styles.css:24-62`.

### Non-token colors (the only three exceptions)

Source: `DESIGN.md`, "Color". Card faces and category marks are the only exceptions, plus one the
user asked for. These are the only places an artboard may use a value outside the token tables.

**Category marks** — `features/categories/category-mark.tsx`, `CATEGORY_MARK_COLORS`. The dot is
`size-2` (8px) and `rounded-full`; the API stores the color name, this map turns it into a tone. One
`light-dark()` pair per name, because the pastels vanish on the light canvas and the card-face tones
are too dim to read as a small dot.

| Name | Value |
| --- | --- |
| `ink` | `light-dark(#4a4a44, #8d8d88)` |
| `signal` | `light-dark(#6b46e0, #a78bfa)` |
| `sand` | `light-dark(#8a6b2a, #d7b978)` |
| `moss` | `light-dark(#2f6b3d, #8fc08c)` |
| `clay` | `light-dark(#9c5136, #d9927b)` |
| `ocean` | `light-dark(#2f6a90, #7fb2d6)` |

**Card faces** — `features/accounts/card-face.tsx`, `CARD_FACE_COLORS`. The face is the same dark
palette in both themes, so its text cannot take the theme's `ink`: brand and number are `#f6f6f2`,
the name is `#c6c6c0`. The face is `aspect-[1.586]`, `max-w-sm`, `border border-line`, `p-5`, all
type in `label-mono`.

| Name | Value |
| --- | --- |
| `ink` | `#1c1c1c` |
| `signal` | `#3b2f57` |
| `sand` | `#4a3f28` |
| `moss` | `#27392b` |
| `clay` | `#432823` |
| `ocean` | `#1e3241` |

**Contact comparison chart** — `features/counterparties/contact-compare-chart-graph.tsx` paints one
pastel per chosen contact, because telling five lines apart by tone needs hues; its total stays
`ink`.

**The brand mark** keeps its own slate `#68758a` in both themes, which is **not** the UI's `signal`.
The lockup is generated by the cozar brand kit and copied, never edited here.

Nothing else takes a raw color.

## Typography

Two families, named by the package and installed by the app.

| Token | Value | Source |
| --- | --- | --- |
| `--font-sans` | `'IBM Plex Sans', ui-sans-serif, system-ui, sans-serif` | `tokens.css` |
| `--font-mono` | `'IBM Plex Mono', ui-monospace, 'SF Mono', monospace` | `tokens.css` |

Installed through `@fontsource/ibm-plex-sans` (400, 500) and `@fontsource/ibm-plex-mono` (400),
imported at `apps/web/src/styles.css:2-4`.

**Artboard fallback.** An artboard is self-contained and cannot load a remote or `@fontsource` font,
so it must use a system stack approximating these — for example
`'IBM Plex Sans', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif` and
`'IBM Plex Mono', ui-monospace, 'SF Mono', Menlo, monospace`. That fallback is an artboard
constraint, **not** the project token: production always ships IBM Plex.

Two weights only: 400 (`--weight-body`) and 500 (`--weight-strong`). Never bold; emphasize by
raising the tone (`muted-foreground` → `ink`). Source: `tokens.css`, `DESIGN.md` "Typography".

### Type scale

Source: `@cozardev/tokens/tokens.css`. Mapped to `@utility type-*` (not `--text-*` theme sizes,
because `cn`/tailwind-merge would read `text-display` as a color) at
`apps/web/src/styles.css:69-96`.

| Token | Size | Leading | Tracking | Utility | Use in the app |
| --- | --- | --- | --- | --- | --- |
| `--type-display-*` | `clamp(2.5rem, 1.6rem + 3.6vw, 4.75rem)` | `0.98` | `-0.038em` | `type-display` | The hero balance, a source's balance |
| `--type-title-*` | `clamp(2rem, 1.4rem + 2.6vw, 3.5rem)` | `1` | `-0.032em` | `type-title` | Page h1, the amount field, the auth statement |
| `--type-heading-*` | `clamp(1.5rem, 1.2rem + 1.2vw, 2.25rem)` | `1.1` | `-0.025em` | `type-heading` | Section labels, net worth, period totals, menu links |
| `--type-heading-sm-*` | `1.25rem` | `1.3` | `-0.01em` | `type-heading-sm` | Dialog and panel titles, row names from `sm` up |
| `--type-body-lg-*` | `1rem` | `1.5rem` | — | Tailwind `text-base` | Rows and prose |
| `--type-body-*` | `0.875rem` | `1.25rem` | — | Tailwind `text-sm` | Hints and errors |
| `--type-label-*` | `11px` | `1.4` | `0.16em` | `label-mono` | All the technical voice: labels, eyebrows, dates, metadata. Uppercase, mono, weight 400. No other mono size is allowed |

`label-mono` is defined at `apps/web/src/styles.css:99-106`.

Numbers: `tabular-nums` everywhere digits stack (`DESIGN.md`, principle 1). A masked last 4 is
always `••••` in `label-mono`.

## Spacing

Source: `@cozardev/tokens/tokens.css`.

| Token | Value | Usage |
| --- | --- | --- |
| `--space-unit` | `0.25rem` | The one step; everything else is a multiple of 4 px |
| `--space-page` | `20px` | Page gutter, default |
| `--space-page-md` | `48px` | Gutter from `48rem` |
| `--space-page-lg` | `80px` | Gutter from `80rem` |
| `--container-page` | `1360px` | The one container's max width |

`container-page` (`apps/web/src/styles.css:108-118`) applies the width, the auto inline margins and
the three gutters.

Section rhythm: sections are separated by space (`py-8 md:py-12`), never by lines or alternating
backgrounds (`DESIGN.md`, "Layout").

## Radius

Source: `@cozardev/tokens/tokens.css`.

| Token | Value |
| --- | --- |
| `--radius` | `0` |
| `--radius-xs` … `--radius-4xl` | `var(--radius)`, all of them |

Square everywhere. The Tailwind `--radius-*` scale is redeclared to zero so a Tailwind app that
imports these tokens gets no rounded corners from `rounded-*`. `rounded-full` remains only for
dots.

### The cut

The one shaped corner: every button **but** `link` (navigation) has its bottom-right corner cut at
45°.

| Token | Value | Size |
| --- | --- | --- |
| `--cut-sm` | `4px` | small buttons |
| `--cut-md` | `6px` | default, including the bottom bar's `+` |
| `--cut-lg` | `8px` | large buttons |

Implemented as `btn-cut` (`apps/web/src/styles.css:125-130`) with `corner-shape: bevel`, never
`clip-path`, so the border and the focus outline follow the cut; where the browser has no
`corner-shape` the button stays square. The angle is always 45°; only the geometry changes.

## Shadows

**None.** The system has no shadow tokens and `DESIGN.md` states it plainly: "No glass, glow,
gradients in text, or decorative shadows." Elevation is expressed by the surface token
(`canvas` → `raised` → `surface`) and by hairlines, never by a drop shadow.

The one fixed overlay is the film grain in the base layer
(`apps/web/src/styles.css:246-256`): `body::after`, `position: fixed`, `inset: 0`, `z-index: 100`,
`pointer-events: none`, `opacity: 0.035`, an inline SVG `feTurbulence` data URI. It is inert and
decorative.

## Motion

Source: `@cozardev/tokens/tokens.css`. One curve, three durations.

| Token | Value |
| --- | --- |
| `--ease-out-expo` | `cubic-bezier(0.16, 1, 0.3, 1)` |
| `--duration-quick` | `300ms` |
| `--duration-link` | `600ms` |
| `--duration-reveal` | `1000ms` |

Only `transform`, `opacity` and color ever animate.

| Pattern | Definition | Where |
| --- | --- | --- |
| `link-draw` | Underline drawn left to right, `background-size 0% → 100%` over `--duration-link`, color over `--duration-quick`; kept at 100% on `[aria-current='page']` | Navigation links (`styles.css:132-142`) |
| `reveal` | `opacity 0 → 1`, `translateY(32px) → none` over `--duration-reveal`, on `[data-shown]`; forced visible under `@media (scripting: none)` | Content entering on scroll (`styles.css:206-221`) |
| `scroll-progress` | A 1px line that fills with page scroll via `animation-timeline: scroll(root)` where supported | Landing (`styles.css:222-230`) |
| `rise` / `word-rise` | `translateY(24px)` and `translateY(110%)` from-states, driven by `animate-rise` (900ms) and `animate-word` (1100ms) | Landing hero only |
| `hold-in` / `hold-draw` | `2.6s infinite alternate`, ending built, so one iteration under reduced motion leaves the drawing whole | Landing feature drawings |
| `blink` | `opacity` at 50%, `1s steps(1) infinite` | Landing |
| Skeletons | Pulse | Every loading view |
| Dialogs | Fade and rise | `DESIGN.md`, "Motion" |
| Confetti | One burst of token-colored squares, about 2.5 s | Reaching a savings goal, only |

**The landing is the one page allowed to perform; the app stays quiet** (`styles.css:144-148`,
`DESIGN.md` "Motion"). An app screen — the overview included — uses `link-draw`, row title and
arrow shifts, dialog fade-and-rise, and skeleton pulses. Nothing else.

### Reduced motion

The package stops everything (`tokens.css`, last block): under `@media (prefers-reduced-motion:
reduce)`, every element and pseudo-element gets `animation-duration: 0.01ms`,
`animation-iteration-count: 1` and `transition-duration: 0.01ms`, all `!important`. Every loop is
authored so its last frame is the complete state.

### Theme switching

`html[data-theme-switching]` kills every transition for one frame, so a palette flip does not leave
text mid-transition on the old colors (`tokens.css`).

## Layout rules

Source: `DESIGN.md`, "Layout" and "Shell".

- One container: `container-page`.
- 12 columns, `gap-x-12` from `lg`. Controlled asymmetry: labels left, content right.
- `Section` (`shared/ui/page.tsx`) has one layout, `rail`: the heading in columns 1-3, content in
  4-12, the action ("View all →", "Add account") under the heading. Below `lg` it collapses to one
  column with the action beside the heading; when the action is too wide it takes its own line.
- Every section heading is two lines: the section LED (a **square** `signal` mark, about 7×7, never
  round) and `0X` with the number in `signal`, above the label in `type-heading` (`ink`). The number
  is sequential per page from 01 and skips nothing; `<Sections>` assigns it in render order, so a
  conditional section takes the next free number. A section without a number is a defect. The page h1
  is `type-title` and is never numbered.
- Documented exception: the overview's `01` total balance is the page's lede, a mono eyebrow above
  the display amount that carries the section LED and its `01` like every section heading, but it is
  still not a `Section` and keeps no rail and no action.
- On the overview, sections pair their content in two columns from `lg` (a chart beside its figures,
  a list beside a list) instead of stacking full width.
- The summary band's two columns are a **container query at 64rem**, not a viewport breakpoint, so it
  stacks whenever the content column is under 1024px (the desktop rail makes that happen at 1280).
  Artboards designed at 390px must therefore stack the band.
- Lists are hairline rows (`rowsClass`: a line above every row and one closing the list). Never one
  box per item.
- Sections are separated by space, never by lines or alternating backgrounds.
- Mobile first: the signed-in shell is a full-height column (top bar, scrolling content, bottom bar
  in its own row below it), so the bottom bar and its `+` never cover content; the content area keeps
  `pb-16` (`xl:pb-24`); dialogs become bottom sheets.
- Desktop rail from `xl` (1280px): 16rem wide on `canvas`, hairline on its right edge, collapsing to
  a 3rem icon rail. Top bar 64px, sticky, `canvas` + hairline. Bottom bar below `xl`: Overview,
  Movements, Accounts, Recurring as icons plus a square `ink` `+`. Never more links in a bar.

## Component rules

- **Numbers first**: the amount is the largest, highest-contrast element of its block
  (`type-display` for a hero balance).
- **A number carries its partial**: a period total puts its change against the previous period under
  the amount, in `label-mono` and `muted-foreground`, e.g. `▲ +124,30 € vs nov`. No green, no red.
  Drawn only where a real previous period exists and it moved (`features/balances/partial.ts`).
- **Currencies never mix**: no FX rates, so totals are per currency; the primary leads and others
  appear as smaller lines.
- **Never hide or invent precision**: show cents when they exist (`$ 45.000,50`), drop them when the
  amount is whole, never round a stored value for display. Sums go through integer cents
  (`features/balances/totals.ts`).
- **Foreign-currency charges show both numbers**: what the card owes as the amount, the original
  charge in mono below it.
- **Honest states**: every data view has a skeleton shaped like its layout, an empty state that
  explains how to start (including "ask your AI assistant"), and an inline error.
- **Recording must take under 10 seconds**: the `+` is always one tap away (bottom bar on mobile, top
  bar on desktop); the amount is the first, largest field and takes focus.
- Buttons: primary is `ink` on `canvas`-colored text with the cut; hover raises toward `signal`.
  Outline buttons use `line-strong`. Navigation links use `link-draw` and never the cut.
- Focus: `:focus-visible` is `outline: 1px solid var(--signal)` with `outline-offset: 4px`
  (`styles.css:239-242`). The base layer sets `border-border` and `outline-signal` on everything.
- Theme choice is a cookie (`theme`: `system` | `light` | `dark`), read by a script in `<head>` so the
  first paint is correct. No `prefers-color-scheme` and no `dark:` variant inside a component: a
  hardcoded `dark:` variant is a bug.
- Contrast lives in a few points: the primary button, the big numbers, small `signal` marks. Never
  `signal` backgrounds, icons, or resting buttons.

## Accessibility rules

Source: `DESIGN.md`, "Accessibility".

- One `h1` per page (the overview's is `sr-only`); section labels are `h2`.
- Every form control has a label; icon-only buttons and links have an `sr-only` name.
- Amounts include a screen-reader prefix ("Income: ", "Expense: ") so color is never the only signal.
- Decorative markers (the section LED, `↳`, `→`, `/`, the partial's `▲`/`▼`, row indices) are
  `aria-hidden`.
- Loading regions use `aria-busy`; errors use `role="alert"`.
- `html` sets `color-scheme` from the theme, so native controls and scrollbars follow the page.
- Lists are `Select` or `Combobox`, never a native `<select>`.
- Every text pair passes WCAG AA in both themes; `faint` is never used for text a person must read.
- The app is bilingual (English, Spanish) from the first screen; every visible string comes from
  `packages/i18n`. Use a hyphen `-` in visible text; no em or en dashes.

## Banned patterns

Recorded so a design never re-proposes them.

| Banned | Source |
| --- | --- |
| Glass, glow, gradients in text, decorative shadows | `DESIGN.md`, opening |
| Bold type (only 400 and 500 exist) | `DESIGN.md`, "Typography" |
| `dark:` variants or `prefers-color-scheme` inside a component | `DESIGN.md`, "Color" |
| Rounded corners anywhere but a dot or the button cut | `tokens.css`, `DESIGN.md` "Layout" |
| `clip-path` for the cut | `styles.css:120-131` |
| One box per list item | `DESIGN.md`, "Layout" |
| Lines or alternating backgrounds between sections | `DESIGN.md`, "Layout" |
| Red for an expense (`destructive` is errors only) | `DESIGN.md`, principle 2 |
| Green or red on a period partial | `DESIGN.md`, principle 10 |
| Mono sizes other than `label-mono` | `styles.css:98`, `DESIGN.md` "Typography" |
| Mixing or converting currencies in a total | `DESIGN.md`, principle 8 |
| Round section markers (the LED is square) | `DESIGN.md`, "Layout" |
| A section with no number, or a page that writes its own index | `DESIGN.md`, "Layout" |
| Landing-style performance motion inside the app | `styles.css:144-148`, `DESIGN.md` "Motion" |
| Em or en dashes in visible text | `DESIGN.md`, "Language" |
| A rail around single-list pages (tried and reverted) | `docs/plans/2026-11-07-dashboard-pages-handoff.md:117-119` |
| Section labels repeating the page h1 | `docs/plans/2026-11-07-dashboard-pages-handoff.md:115-116` |
| New colors, cards or boxed lists on the overview | `odd/tasks/dashboard-distribution.md` S7 |

## Known open limits

- Chart animation is off unconditionally, with no reduced-motion check
  (`docs/plans/2026-10-19-web-redesign.md:52`).
- Balance history month-ends are UTC (`docs/plans/2026-10-19-web-redesign.md:49`).
- The authenticated top bar never renders in local validation: `workerd` cannot start, so only the
  gitignored mock harness proves layout (`docs/plans/2026-11-07-dashboard-pages-handoff.md:94-95`,
  `odd/tasks/dashboard-shell.md:58`).
- Grid items need `min-w-0`; a `type-display` amount inside a 5/12 column caused a 52px overflow at
  1100 (`odd/tasks/dashboard-distribution.md:40`).
- Recharts `YAxis width=64` so labels are not clipped at 7 columns
  (`docs/plans/2026-11-07-dashboard-pages-handoff.md:123`).
