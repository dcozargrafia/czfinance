# Category spending

`/spending`: what the expenses of one calendar month went to, per category and currency, compared with the
month before. Definition and rejected alternatives: [docs/plans/2026-12-15-category-spending-charts.md](../../docs/plans/2026-12-15-category-spending-charts.md).
Branch `feat/category-spending`.

## Specs

- **S1** — «¿en qué se me va la plata este mes?» (answer «1 A»): `/spending` lists, for the selected month, the expense total per category.
- **S2** — «qué tipo de gráfica sirve para eso» (answers «2 sí», «4 si», «sí a todo»): horizontal `div` bars, largest first, no recharts; each row shows the category mark, name, a bar in `--ink`, the amount and its share of that currency's total. Every category with spending above zero, no "Others".
- **S3** — «en qué pantalla vive (página propia, dashboard, detalle de categoría)» (answer «5 sí»): a page of its own, `/spending`, in the main navigation, labelled «Gasto por categoría / Spending by category».
- **S4** — «Rango de fechas» (answer «6 sí»): one calendar month in the user's time zone, the current month by default, ‹ › move one month, › disabled on the current month.
- **S5** — «comparación con períodos anteriores» («sí a todo»): each row and the month total state the change against the previous month in text, without color, e.g. «+12 % vs nov»; «nuevo» when the previous month had none.
- **S6** — «subcategorías»: not supported; categories have no parent. One row per category.
- **S7** — «multimoneda» (answer «8 sí»): one block per currency with spending, primary currency first; never converted or summed across currencies.
- **S8** — «si se excluyen las cuentas de ahorro (el split disponible/apartado del PR #38)» (answer «9 sí»): they are not excluded; every account's expenses count.
- **S9** — gasto = only `type = 'expense'`, gross (answer «3 Sí»); transfers and balance adjustments never count (D3); installments count their monthly share, matching `/budgets` for the same category and month (answer «7 si»).
- **S10** — «Si hace falta un endpoint nuevo o alcanza con uno existente»: a new endpoint `GET /api/spending/by-category?month=YYYY-MM`.
- **S11** — «si conviene exponerlo como tool MCP» (answer «10 sí»): read-only tool `spending_by_category` taking a month, returning the same data as S10.
- **S12** — «El caso móvil a 390px»: no horizontal scroll or clipped names at 390px; checked at 390/1024/1280/1440 on a rendered screenshot.
- **S13** — «la accesibilidad (cómo se lee la gráfica sin ver los colores)»: a semantic list; each row reads as text (category, amount, share, change); the bar is `aria-hidden`; nothing relies on color; axe 0 violations.
- **S14** — tapping a row opens `/transactions` filtered by that category, expenses and the month. Installment mismatch: «Aceptarlo y explicarlo (recomendado)» — a short note under the list says installments count their share of the month while the list shows the whole purchase.
- **S15** — an empty month shows `Empty` («Sin gastos en {mes}»), not an alert.

## Tasks

| ID | Specs | Route | Commit |
| --- | --- | --- | --- |
| T1 | S1, S5-S11 | inline — API use case, pure aggregation + tests, route, MCP tool, docs/mcp.md | `5383271` |
| T2 | S2-S4, S12-S15 | worker — web page, nav, route, i18n, `/transactions` `categoryId` search, smoke test, docs/screens.md, docs/fork.md | `1a530e1` |
| T3 | S12, S13 | inline (mock harness by a worker) — full checks, render at 390/1024/1280/1440, axe; fixes "<1 %" share | `814e196` |

## Log

- **L1** — User's original request: «Quiero DEFINIR (no implementar todavía) una feature nueva para CZFinance: gráficas de lo gastado por categoría.» … «Qué pregunta contesta la gráfica (¿en qué se me va la plata este mes? ¿cómo evoluciona una categoría?), qué tipo de gráfica sirve para eso y en qué pantalla vive (página propia, dashboard, detalle de categoría).» «Rango de fechas, comparación con períodos anteriores, subcategorías, multimoneda, y si se excluyen las cuentas de ahorro (el split disponible/apartado del PR #38).» «Si hace falta un endpoint nuevo o alcanza con uno existente, y si conviene exponerlo como tool MCP.» «El caso móvil a 390px y la accesibilidad (cómo se lee la gráfica sin ver los colores).»
- **L2** — Answers: «1 A», «2 sí», «3 Sí»; «4 si» … «10 sí»; «sí a todo» (Q11-Q16); «dale» (write the definition).
- **L3** — «vale pues vamos a implementarla». Open questions answered: installments «Aceptarlo y explicarlo (recomendado)»; nav label «Gasto por categoría / Spending by category».
- **L4** — T3 evidence: mock harness (`apps/web/mock/`, gitignored) rendered with Playwright + system Chrome at 390/1024/1280/1440, normal and empty month: horizontal overflow 0 and axe (wcag2a/2aa/21aa) 0 violations in all 8; each row's link reads as one text («Vivienda Gasto: 1.250.000 COP 44 % del total Cambio: = vs nov»). Defect found and fixed: a 12.000 of 2.858.500 COP row showed «0 % del total»; it now shows «<1 % del total». `/calendar` needed `useNavigate({ from: '/calendar' })` because `/spending`'s `month` (string) and `/calendar`'s (number) merge in TanStack Router's search schema. `docs/fork.md` hit the 20,000-byte hook limit; its procedures moved to `docs/fork-workflow.md`.
