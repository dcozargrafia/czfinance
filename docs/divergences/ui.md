# Divergences — Web UI and screens (D17–D18, D23–D24)

Index and rules: [fork.md](../fork.md). How to refresh, send back upstream and keep merges cheap: [fork-workflow.md](../fork-workflow.md).

## D17

| How | Detail |
| --- | --- |
| What | The overview redesign: `/overview` answers three questions (what the month costs per category against its budget, the balances right now, whether anything waits for review) and stops competing with them. Three blocks left without being deleted: the month forecast moved to `/calendar` as its 02, the safe-to-spend card to `/budgets` as its 01, and net worth with its per-currency assets, liabilities and net and the 3M / 12M balance history chart to `/accounts` as its 01, so the band keeps only the total balance in the primary currency. The period is reduced to the month (Week and Year are gone), recent movements drop from 8 to 5, the titles are short (Gastos, Cuentas, Últimos movimientos), the new Gastos block lists the top 5 categories per currency with every bar on one shared scale (spent over the largest of the five) and the budget as a mark on that same scale, and a block with no data renders nothing at all, the section numbering taking the next free number so the visible sequence never skips |
| Files | `apps/web/src/features/balances/overview-page.tsx`, `overview-spending.tsx`, `overview-period.tsx`, `apps/web/src/features/calendar/calendar-page.tsx`, `apps/web/src/features/budgets/budgets-page.tsx`, `apps/web/src/features/accounts/accounts-page.tsx`, `docs/architecture.md`, `docs/screens.md`, `docs/features.md`, `DESIGN.md`, both i18n catalogs |
| Our commits | `feat/overview-redesign`: `556f241` (the month forecast to `/calendar`), `3edb196` (safe-to-spend to `/budgets`), `cb59ed7` (net worth to `/accounts`), `92b71fb` (the month control and the Gastos block), `cabfd11` (short titles, hidden empty blocks, five movements), then the fixes `ec1337f` (the budget mark kept inside its track), `c0cf410` (a lone accounts or cards half takes the full width), `da99e5a` (a failed overview block keeps its place with an alert instead of reading as empty), `7208827` and `e2a0358` (a balances failure on `/accounts` shows an alert instead of zero wealth), plus this branch's docs commits |
| Why | Dani's brief: «hay mucha info que no me sirve de mucho» and «quiero ver en qué se me va el dinero por categoría (y comparando con el presupuesto)». The overview lacked what he opens it for and carried blocks that already belong to other screens; nothing was deleted, each block moved to the page that owns its data |
| Upstream | **Never as-is.** Checked against `upstream/develop` at `b342114`: its `overview-page.tsx` still renders the month section (forecast chart beside the safe-to-spend card) and the net worth section, and no `overview-spending.tsx` exists there. This is CZFinance's product direction for its own home screen, not a shared defect fix |

## D18

| How | Detail |
| --- | --- |
| What | The design-canvas convention: the synced design system (`design/system.md` and `design/system.html`) is tracked, while every artboard folder under `design/` is gitignored (`design/*/`) and throwaway. The artboards are deleted once the chosen direction is implemented and verified, so only the reference that outlives a feature travels in git |
| Files | `.gitignore` (`design/*/`), `design/system.md`, `design/system.html` |
| Our commits | `a6b8670` (this branch, with D16's root `design/` docs tier in `b655fb9`) |
| Why | Dani, verbatim: «los designs no los queremos conservar una vez estén hechos, pero el system sí». `design/*/` ignores the slug folders without touching the two tracked files at the root of `design/`, which the docs tier that D16 added is what lets be committed at their size |
| Upstream | **Never as-is.** Checked against `upstream/develop` at `b342114`: upstream has no `design/` folder. The rule exists for this fork's own design canvas and its root `design/` docs tier |

## D23

| How | Detail |
| --- | --- |
| What | The Notifications section explains what to do when push is unavailable: on iPhone/iPad (iOS 16.4+) in a Safari tab it gives the Add to Home Screen steps instead of "this browser cannot"; `denied` comes first; a Worker without VAPID keys (`503 push_not_configured`) is named as a server configuration problem with the three VAPID variable names; Brave gets the Google-services hint |
| Files | `apps/web/src/features/settings/push-state.ts`, `push-section.tsx`, `push-api.ts`, both i18n catalogs, `docs/screens.md` |
| Our commits | this branch (`feat/81-push-messages`) |
| Why | First real runs on an iPhone in Safari showed «Este navegador no puede mostrar notificaciones», when the answer was "install it from the Share menu"; and a missing VAPID key showed an unexplained server error |
| Upstream | **Candidate.** Checked on 2026-12-18: upstream has the push section but not these states; iOS install instructions and the Brave hint are general, the VAPID hint names this fork's Worker variables |

## D24

| How | Detail |
| --- | --- |
| What | Recording a new movement takes less: the form proposes the last source used for that type on this device (kept in `localStorage` under `dqfinance:last-source:<userId>:<type>`, written only after a successful create; fallback the only source, else none) and the category that source uses most among its last 50 movements of that type (ignoring excluded "No cuenta" movements, system categories and categories the form does not offer; a tie goes to the most recent, and with no history the first category). The amount, the source and the category stay up front (the source before the category, since the suggestion derives from it, and the primary-currency amount only when a foreign charge needs it); date, the card's currency, "No cuenta", installments (expenses only), contact, title and description go under a folded "More details", open by default only when a contact comes prefilled. Every new movement folds, whichever `+` opened it; an edit keeps every field visible, and a category picked by hand is never overwritten by a later suggestion. The `compact`/`compactDetails` props are gone |
| Files | `apps/web/src/features/transactions/quick-defaults.ts`, `quick-defaults.test.ts`, `new-transaction-form.tsx`, `apps/web/src/features/transfers/new-operation-dialog.tsx`, `apps/web/src/routes/_app.tsx`, `apps/web/src/test/quick-movement-form.test.tsx`, `exclude-transactions.test.tsx`, `docs/screens.md` |
| Our commits | this branch (`feat/56-quick-movement-form`) |
| Why | Issue #56: «Make recording a movement faster: Preselect the last source used, and the most-used category for that source. Show only amount, category and source up front; date, contact, installments, title and description go under "More details". Editing an existing movement keeps all fields visible.» Done when: «A new expense needs amount + one tap on a phone at 390 px» |
| Upstream | **Candidate.** Checked against `upstream/develop` at `b342114`: its `new-transaction-form.tsx` starts with an empty source, has no category suggestion and folds the optional fields only under the `compactDetails` prop the mobile bottom bar passed, and no `quick-defaults.ts` exists there. General quick-entry ergonomics, nothing specific to this fork |
