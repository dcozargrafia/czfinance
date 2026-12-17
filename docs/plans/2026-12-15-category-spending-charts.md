# Category spending charts — definition

Status: defined, not built. Defined in conversation on 2026-12-15; no branch, no `odd/tasks` file yet.
Quotes in Spanish are the user's words, verbatim.

## Problem

The user asked for «gráficas de lo gastado por categoría». The question the v1 answers is
«¿en qué se me va la plata este mes?».

Today the app only shows spending by category for **one contact** (`/contacts/$id`, built as plain
`div` bars, `docs/plans/2026-10-19-contact-detail-page-plan.md:24-29`) and for **budgeted categories in
the current month** (`/budgets`, `apps/api/src/features/budgets/list-budgets.ts:32-112`). No screen,
endpoint or MCP tool totals all expense movements by category.

## Decisions

| # | Decision | Discarded, and why |
| --- | --- | --- |
| 1 | The chart answers «¿en qué se me va la plata este mes?»: how one period's spending splits across categories. | «¿cómo evoluciona una categoría?» — a different chart (time series) and a different screen; left for its own definition. |
| 2 | Horizontal bars, sorted largest first, with the amount and the share written on each row. | Pie/donut — angles compare worse than lengths, labels do not fit at 390px, and `docs/plans/2026-11-06-migarra-demo-analysis.md:147` already rejected "donuts and pastel composition bars". |
| 3 | "Spent" = `transaction.type = 'expense'` only, gross. Transfers and balance adjustments never count (D3). | Net per category (subtracting refunds/income) — produces negative bars and disagrees with `/budgets`. |
| 4 | Bars are plain `div` + CSS, the pattern of the contact page, not recharts. | Recharts (the pattern of `forecast-chart*` and `contact-*-chart*`) — ~344 kB for bars a `div` draws, forces a duplicate `sr-only` table because of `accessibilityLayer={false}`, and Y-axis labels clip at 390px (`contact-compare-chart-graph.tsx:103`). This departs from the initial brief "reusá su patrón"; recharts stays the choice for the future time-series chart. |
| 5 | Its own page, `/spending`, with a navigation entry in `apps/web/src/shared/navigation.ts`. | `/overview` — already full (forecast, safe-to-spend, net worth, balance). `/budgets` — mixes plan with actuals and has no place for unbudgeted categories. Category detail page — does not exist and belongs to the discarded question in #1. |
| 6 | Period = calendar month in `settings.timezone`, navigated with ‹ ›; defaults to the current month. Same period as budgets. | Free from/to range — needs a date picker on mobile and complicates the comparison. Presets (30 days, 3 months, year) — "last 30 days" disagrees with budgets. |
| 7 | Installment purchases are spread month by month with `shareInMonth` (`apps/api/src/features/transactions/installments.ts:24-47`), as budgets do. | Whole amount on the purchase date — fake spikes, and `/spending` would disagree with `/budgets` for the same category and month. |
| 8 | One block per currency that had spending, primary currency first. No conversion (D5: no FX rates). | A currency selector — hides spending in the other currencies. |
| 9 | Every account counts, savings and investment ones included: the available/set-aside split of PR #38 (`apps/api/src/features/accounts/is-set-aside.ts`) is **not** applied. It is a balance concept used only by safe-to-spend. | Excluding set-aside accounts — an expense paid from savings is still money spent; it would also disagree with budgets. |
| 10 | A new use case in `apps/api/src/features/spending/`, served by a new endpoint and by a read-only MCP tool `spending_by_category` (month parameter, `readOnlyHint`, response wrapped in an object). Query modelled on `apps/api/src/features/counterparties/get-counterparty.ts:73-128`. | Reusing an existing endpoint — none fits: `/api/transactions/summary` groups by type and currency only, `/api/budgets` covers budgeted categories only, `/api/counterparties/:id` is per contact. No MCP tool. |
| 11 | Comparison with the previous month as text on each row and on the total («+12 % vs nov»), with no color; «nuevo» when the category had no spending the month before. | A ghost bar per row — doubles the noise at 390px and needs color to tell bars apart. Red/green deltas — DESIGN.md principle 2: expenses are normal, not alarming. |
| 12 | Every category with spending above zero is shown; no "Others" bucket. Share = row / total of that currency. | Top N + "Others" — hides exactly what the user wants to see and needs an arbitrary N. |
| 13 | A row links to `/transactions?type=expense&categoryId=…&from=…&to=…`. The API already filters by `categoryId` (`list-transactions.ts:91`); the web route's search schema (`apps/web/src/routes/_app/transactions.tsx:6-15`) gains `categoryId`. | No interaction — a dead end. An in-page detail panel — duplicates the transactions list. |
| 14 | Bars in `--ink` (the expense color); the category is identified by its `category-mark` icon beside the name. | One color per category — needs decoding and approaches the rejected pastel composition. |
| 15 | No budget limit drawn on the bars in v1. | Budget marker per bar — `/budgets` already answers it; mixing both questions makes the colorless reading harder. |
| 16 | A month with no expenses shows `Empty` («Sin gastos en {mes}»), without `role="alert"`. › is disabled on the current month. | Treating it as an error; allowing future months, which can hold no spending. |

## Specs

- **S1** — The page answers «¿en qué se me va la plata este mes?» (Q1, «1 A»): `/spending` lists, for the selected month, the expense total per category.
- **S2** — «qué tipo de gráfica sirve para eso»: horizontal `div` bars sorted largest first; each row shows the category mark, name, bar, amount and share of its currency's total (decisions 2, 4, 12, 14).
- **S3** — «en qué pantalla vive (página propia, dashboard, detalle de categoría)»: a page of its own, `/spending`, reachable from the main navigation (decision 5).
- **S4** — «Rango de fechas»: one calendar month in the user's time zone, current month by default, ‹ › to move one month, › disabled on the current month (decisions 6, 16).
- **S5** — «comparación con períodos anteriores»: each row and the month total state the change against the previous month in text, without color, or «nuevo» when the previous month had none (decision 11).
- **S6** — «subcategorías»: not supported; categories have no parent (`odd/tasks/custom-categories.md`, Out of scope). Each category is one row.
- **S7** — «multimoneda»: one block per currency with spending, primary first; amounts are never converted or summed across currencies (decision 8).
- **S8** — «si se excluyen las cuentas de ahorro (el split disponible/apartado del PR #38)»: they are not excluded; every account's expenses count (decision 9).
- **S9** — What counts: only `type = 'expense'` movements, gross; transfers and balance adjustments never count (D3); installments count their monthly share, matching `/budgets` for the same category and month (decisions 3, 7).
- **S10** — «Si hace falta un endpoint nuevo o alcanza con uno existente»: a new endpoint, backed by one use case shared with S11 (decision 10).
- **S11** — «si conviene exponerlo como tool MCP»: yes, read-only tool `spending_by_category` taking a month, returning the same data as S10 (decision 10).
- **S12** — «El caso móvil a 390px»: the page renders without horizontal scroll or clipped names at 390px, and is checked at 390/1024/1280/1440 with a rendered screenshot.
- **S13** — «la accesibilidad (cómo se lee la gráfica sin ver los colores)»: the chart is a semantic list; each row reads as text (category, amount, share, change); the bar is `aria-hidden`; no information is carried by color alone; axe reports 0 violations.
- **S14** — Tapping a row opens `/transactions` filtered by that category, expenses and the month (decision 13).
- **S15** — An empty month shows `Empty` («Sin gastos en {mes}»), not an alert (decision 16).

## Out of scope

- How one category evolves over time, and a category detail page.
- Free date ranges and presets other than the calendar month.
- Comparison against the same month last year or against an average.
- Subcategories.
- Currency conversion.
- Budget limits drawn on the bars.
- Income by category.

## Open questions

1. **Installments in the drill-down (S14):** `/transactions` shows an installment purchase at its full amount in its purchase month, while the row shows only that month's share. Accept and explain, or mark installment rows in the list?
2. **Navigation label:** "Gastos" or "Gasto por categoría" — check GLOSSARY.md before naming the noun.
3. **Second-currency totals:** budgets in a second currency report `spent: 0` (`docs/plans/2026-10-23-feature-review-handoff.md:20`). Not this feature's bug, but S7 needs a test with a non-primary currency so it does not repeat it.
4. **`docs/fork.md`:** if upstream has no such page, the pull request that builds it adds its row there.
