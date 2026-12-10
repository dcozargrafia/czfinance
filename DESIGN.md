# DQFinance — Design

The UI is built on the cozar design system ([`@cozardev/tokens`](https://www.npmjs.com/package/@cozardev/tokens)), inspired by the editorial language of [diegoquinfa.dev](https://diegoquinfa.dev): a dark studio where numbers and type coexist. Hierarchy comes from **scale and tone**, not color: a balance can take half the screen while its metadata barely whispers below it. Lots of empty space, near-monochrome, one slate signal, square corners, hairlines between rows. No glass, glow, gradients in text, or decorative shadows.

People open the app to answer "where did my money go?" and "did I record that?". Every screen answers those fast. Nothing competes with the numbers.

The palette, both themes, the type scale, spacing, radius and motion come from `@cozardev/tokens`; its `DESIGN.md` (in `node_modules/@cozardev/tokens/`) is the source of truth for them. `apps/web/src/styles.css` imports the package and keeps only what is DQFinance's own: `income` and `expense`, the Tailwind mapping of the tokens to classes, the utilities and the base layer. This file explains how the app uses them. When this file and `styles.css` disagree, fix whichever one is wrong in the same change; a value the package owns changes in the package.

## Logo

The mark is a **dq ligature**: `d` and `q` are mirror images (a bowl on the left, a stem on the right), so they share one square bowl and one stem that rises (the `d`) and drops (the `q`), like money in and out of a ledger column. The descender is the one `signal` touch; the rest is `ink`. In the lockup the ligature stands in for "dq" and "FINANCE" follows in Geist Mono Medium, uppercase, tracked 0.16em like `label-mono`, in `muted-foreground`, with its cap height on the bowl's x-height: the mark speaks in scale, the name in the app's technical voice.

| File (`apps/web/public/`) | Use |
| --- | --- |
| `logo.svg` | Lockup, tight bounds, transparent. Top bar and the signed-out layout (`h-7`); on `/sign-in` it sits inline in the panel title instead ("Sign in to [logo]"), also at `h-7`. |
| `logo-mark.svg` | The ligature alone on `canvas`, 512 px. Avatars, social, store icons. |
| `favicon.svg` | The mark at 32 px with a heavier stroke so the counter survives at 16 px. |
| `apple-touch-icon.png`, `icon-512.png` | Raster exports of `logo-mark.svg`. |

Rules: square corners, never rounded or outlined; only on `canvas` or `raised` (on `paper` use the mark with its own `canvas` square); never recolor the descender or tint the bowl; keep clear space of one bowl width around it. The wordmark is outlined paths from Geist Mono Medium (no font dependency); a sans "finance" read as generic next to the constructed mark. The stem is symmetric: it rises above the x-height as far as it drops below the baseline.

The lockup never goes below `h-7`. The bowl is a hairline outline, so under about 20 px wide the counter closes up and the mark reads as a missing image; `favicon.svg` is the variant for sizes the lockup cannot reach.

## Principles for financial tracking

1. **Numbers first.** The amount is the largest, highest-contrast element of its block. Use `tabular-nums` everywhere digits stack.
2. **Expenses are normal, not alarming.** An expense uses `ink` with a `−` (U+2212). Income gets the `income` green and a `+`. Red (`destructive`) is reserved for errors.
3. **Never hide or invent precision.** Show cents when they exist (`$ 45.000,50`) and drop them when the amount is whole. Never round a stored value for display. Sums go through integer cents (`features/balances/totals.ts`).
4. **Recording must take under 10 seconds.** The "+" is always one tap away (bottom bar on mobile, top bar on desktop). The amount is the first, largest field and takes focus. Smart defaults: expense, today, the source's currency.
5. **Say who is acting.** The consent screen names the agent and lists permissions in plain language, never raw scopes.
6. **Honest states.** Every data view has a skeleton shaped like its layout, an empty state that explains how to start (including "ask your AI assistant"), and an inline error.
7. **Foreign-currency charges show both numbers.** A card charge in another currency shows what the card owes as the amount, with the original charge in mono below it. Card debt, net worth and reports stay in the card's currency.
8. **Currencies never mix.** There are no FX rates, so totals are per currency. The primary currency leads; others appear as smaller lines.
9. **The UI speaks the user's language.** Every string comes from `packages/i18n`; there are no literals.
10. **A number carries its partial.** A period total puts its change against the previous period under the amount, in `label-mono` and `muted-foreground`: `▲ +124,30 € vs nov`. No green, no red. The delta is in cents, compared only inside one currency, and drawn only where a real previous period exists and it moved (`features/balances/partial.ts`).

## Color

Two themes with one palette of roles. Use the tokens by name (`bg-canvas`, `text-muted-foreground`, `border-line`), never raw hex. The values, the two dark selectors (system and reader's choice) and `color-scheme` live in `@cozardev/tokens`, not here. How the app uses each role:

| Token | Role in DQFinance |
| --- | --- |
| `canvas` (= `background`) | Page, bars, menu |
| `raised` (= `card`, `popover`) | Dialogs, the auth panel |
| `surface` (= `muted`, `secondary`, `accent`) | Filled inputs, skeletons, hover backgrounds |
| `ink` (= `foreground`, `primary`) | Amounts, titles, active links, the primary button |
| `soft` | Secondary amounts, tags |
| `muted-foreground` | Labels, metadata, dates |
| `faint` | Decorative only: `/` separators, row indices, arrows at rest |
| `line` / `line-strong` | Hairlines / chip and outline-button borders |
| `line-control` (= `input`) | The boundary of a form control, held to 3:1 (WCAG 1.4.11) |
| `signal` (= `ring`) | The section LED (the square before section labels), the active tab mark, focus, hover of the primary button. Slate, from the cozar mark |
| `destructive` | Errors only |

Two tokens are the app's own and live in `styles.css`, because the system knows nothing of money:

| Token | Dark | Light | Role |
| --- | --- | --- | --- |
| `income` | `#6fd09c` | `#1c7f52` | Income amounts only (one `light-dark()` pair) |
| `expense` | = `ink` | = `ink` | Expense amounts |

The shadcn names (`background`, `card`, `primary`...) map onto these values so the primitives keep working; `signal` exists because shadcn's `accent` is a hover background.

Rules:

- **The reader picks the theme, not the component.** No `prefers-color-scheme` and no `dark:` variant inside a component: the palette swaps in `styles.css` and every surface reads a token, so a hardcoded `dark:` variant is a bug.
- The choice is a cookie, not a setting: `theme`, holding `system`, `light` or `dark`, written by the shell button and the Settings picker (one preference, two doors) and read by a script in `<head>` so the first paint is already correct. With no choice, the system decides.
- Contrast lives in a few points: the primary button, the big numbers, small `signal` marks. Never `signal` backgrounds, icons, or resting buttons.
- Every text pair passes WCAG AA in both themes. `faint` is never used for text a person must read.
- **Card faces and category marks are the only exceptions**, and the only non-token colors in the app, with one more the user asked for: the comparison chart on `/contacts` paints one pastel tone per chosen contact (`features/counterparties/contact-compare-chart-graph.tsx`), because telling five lines apart by tone needs hues, and its total stays `ink`. The API stores a color name (`ink`, `signal`, `sand`, `moss`, `clay`, `ocean`); `features/accounts/card-face.tsx` maps it once to a fixed dark palette that stays dark in both themes (a card is a dark object on paper, and its text is fixed light), and `features/categories/category-mark.tsx` maps it once to a readable tone for the small dot a category carries, one `light-dark()` pair per name because the pastels vanish on paper. Nothing else takes a raw color.

## Typography

**IBM Plex Sans** for everything a person reads; **IBM Plex Mono** (`label-mono`: 11px, uppercase, 0.16em tracking) for the technical voice: navigation, section indexes, form labels, dates, metadata, tags. Do not invent other mono sizes.

Two weights only: 400 and 500. Never bold; emphasize by raising the tone (`muted-foreground` → `ink`).

| Utility | Size | Use |
| --- | --- | --- |
| `type-display` | clamp 40 → 76px | The hero balance, a source's balance |
| `type-title` | clamp 32 → 56px | Page h1 (a source's name), the amount field, the auth statement |
| `type-heading` | clamp 24 → 36px | Section labels, net worth, period totals, menu links |
| `type-heading-sm` | 20px | Dialog and panel titles, row names from `sm` up |
| `text-base` / `text-sm` | 16 / 14px | Rows and prose / hints and errors |
| `label-mono` | 11px mono | All metadata |

A masked last 4 is always `••••` (four bullets) in `label-mono`, on every screen.

The numbers are the package's `--type-*` tokens; the utilities only read them. The scale is `@utility type-*`, not `--text-*` theme sizes: `cn` (tailwind-merge) would read `text-display` as a color and drop it next to `text-ink`.

## Layout

- One container: `container-page` (max 1360px, gutters 20 / 48 / 80px).
- 12 columns with `gap-x-12` from `lg`. **Controlled asymmetry:** labels left, content right.
- `Section` (`shared/ui/page.tsx`) has one layout, `rail`: the heading in columns 1-3, content in 4-12, and its action ("View all →", "Add account") under the heading. Below `lg` it collapses to one column with the action beside the heading. When the action is too wide for the space beside the heading, it takes its own line instead of crushing the label.
- Every `Section` is the same block, on every page, including the signed-in detail pages: the heading is two lines, the section LED (a square `signal` mark about 7×7, never round) and `0X` with the number in `signal` above the label in `type-heading` (`ink`), and the action sits under the label in the rail. The number is sequential per page, starting at 01, and skips nothing; a section without a number is a defect. `<Sections>` assigns it in render order, so no page writes an index, and a section that renders only sometimes (like the import columns step) takes the next free number, so the visible sequence never skips a number. The page h1 stays `type-title` and is never numbered. The one documented exception is the overview's `01` total balance: it is the page's lede, a bare mono eyebrow above the display amount, not a `Section`, and the only number on that page that is not a section heading. On the overview the sections pair their content in two columns from `lg` (a chart beside its figures, a list beside its list) instead of stacking full width, and `<Sections>` numbers them in the order that renders, because "To confirm" renders only when it has items. The summary band's two columns are a container query at 64rem, not a viewport breakpoint, so it stacks whenever the content column is under 1024px (the rail makes that happen at 1280).
- Sections are separated by space (`py-8 md:py-12`), never by lines or alternating backgrounds.
- Lists are hairline rows (`rowsClass`: a line above every row and one closing the list). Never one box per item.
- Corners are square everywhere (every `--radius-*` reads the package's `--radius`, which is 0). `rounded-full` remains only for dots. The one exception is the cut: every button but `link` (navigation) has its bottom-right corner cut at 45° (`btn-cut`: `corner-shape: bevel`, sized by `--cut-sm`, `--cut-md` and `--cut-lg` in `styles.css` (4, 6 and 8px) for small, default and large buttons, including the bottom bar's "+"); where the browser has no `corner-shape` the button stays square. Never `clip-path`, which would clip the border and the focus outline.
- Mobile first: the main content leaves room for the bottom bar (`pb-32`), and dialogs become bottom sheets.

## Shell

- **Desktop rail** (from `xl`, 1280px): 16rem wide on `canvas`, with a hairline on its right edge. The logo lockup at the top, then every destination as a mono row with a lucide icon, in this order: Overview, Movements, To review, Import, Accounts, Transfers, Recurring, Calendar, Savings, Budgets, Contacts, Settings. The order and which surfaces each destination appears on (rail, bottom bar, menu) live in `shared/navigation.ts`. The current route is `ink` with a 1px `signal` mark at the row's left edge. It collapses to the 3rem icon rail, where a row shows its label in a tooltip. The toggle is the ghost icon button in the rail footer, mirrored in the top bar; Ctrl/Cmd+B toggles it too. The state lives in memory.
- **Top bar** (64px, `canvas` + hairline, sticky): at `xl` it holds only the rail toggle, the primary "New movement" button and the avatar, a square with the user's initials (mono) that opens a dropdown with the name and email (mono), Settings and Sign out. Below `xl` it keeps the logo lockup, "Menu" and, from `lg`, "New movement".
- **Bottom bar** (below `xl`): Overview, Movements, Accounts, Recurring as icons (accessible names in `sr-only`), the current one in `ink` with a 1px `signal` mark on top, and a square `ink` "+" that opens New movement. The rest of the phone shell is unchanged, with "Menu" opening a full-screen menu with every destination as a large numbered link (`01`... in `faint`, the current one in `signal`), the name, the email, and "Sign out". Never more links in a bar: a new page goes in the rail and the menu.

## Components

The catalogue of components and the checklist for every added one: [docs/components.md](./docs/components.md).

## Screens

What each route holds is in [docs/screens.md](docs/screens.md): the sign-in and consent panels,
the onboarding wizard, the overview, accounts and their create pages, movements, the import,
transfers, recurring, the calendar, contacts and settings.

## Motion

Quiet and useful. `--ease-out-expo` (`cubic-bezier(0.16, 1, 0.3, 1)`), 300-600ms, only `transform`, `opacity` and color. Underlines draw left to right; row titles and arrows shift in their direction; dialogs fade and rise. Skeletons pulse. A 3.5 % film grain sits in a fixed, inert layer. `prefers-reduced-motion` stops every transition and animation.

**The landing is the one exception.** It sells the app, so it performs, still in the same tokens and still only `transform`, `opacity` and color (`features/landing`):

- `LedgerField`: a canvas of square `ink` dots behind the hero and the closing call to action, breathing with a slow wave, lit around the cursor, crossed now and then by a `signal` pulse along a row or column. It pauses off screen and in a hidden tab; with reduced motion it draws one still frame.
- The hero's words rise out of their own line (`animate-word`), and the rest of it follows (`animate-rise`).
- `LiveLedger`: movements arrive and the total eases to its new sum, so the hero shows that a balance is computed.
- `AgentChat`: a scripted conversation in an assistant's own app (Grok, Claude, ChatGPT, Gemini, switchable), with the real tool names; a `signal` dot crosses the MCP line while a tool runs. It always says it is the assistant's app, never a DQFinance chatbot.
- `ScrollStatement`: "How it works" is one `type-title` paragraph whose words go from 16 % to full `ink` as it scrolls past, instead of numbered columns.
- `ConnectSteps`: the three steps to connect an assistant as a timeline a `signal` node walks down; each step shows what happens there (the address typing in, the real consent permissions ticking, the connection) instead of a paragraph.
- `FeatureGrid`: the features as a ruled grid (lines between cells, never boxes), each with a small looping drawing in `ink`, `soft` and one `signal` touch, a title and one line. The drawings loop with `alternate` and end built, so reduced motion leaves them whole.
- `OpenSource`: the pitch, the stack as badges, "Deploy to Cloudflare" and a terminal typing the deploy by hand from the README.
- `Reveal` lifts each block the first time it scrolls into view; the screens follow the scroll (`ScreensShowcase`: the tabs and the screenshot pin to the viewport inside a taller track, the scroll through it picks the tab, and the tab's top line fills in `signal` with it); a 1px `signal` line under the top bar follows the scroll where scroll timelines exist.

No dependency: CSS keyframes in `styles.css`, `IntersectionObserver` and one canvas.

The one other exception is the confetti on reaching a savings goal: one burst of token-colored squares over the goals page, about 2.5 seconds, skipped under reduced motion.

## Language

The app is bilingual (English and Spanish) from the first screen. The catalog is `packages/i18n`, and every visible string comes from it, so a new string missing from `messages/en.json` or `messages/es.json` breaks the type check. Use a hyphen `-` in visible text; no em or en dashes.

Before signing in, the language follows the browser and the Paraglide cookie. After signing in, the user's saved preference wins, and the picker in Settings writes it back through `PATCH /api/settings`.

## Accessibility

- One `h1` per page (the overview's is `sr-only`); section labels are `h2`.
- Every form control has a label. Icon-only buttons and links have an `sr-only` name.
- Amounts include a screen-reader prefix ("Income: ", "Expense: ") so color is never the only signal.
- Decorative markers (the section LED, `↳`, `→`, `/`, the partial's `▲`/`▼`, row indices) are `aria-hidden`.
- Loading regions use `aria-busy`. Errors use `role="alert"`.
- `html` sets `color-scheme` from the theme (`light`, or `dark` for the system's choice and for the reader's), so native controls, scrollbars and form widgets follow the page instead of the system. Lists are `Select` or `Combobox`, never a native `<select>`, whose dropdown Windows paints with the system theme.
