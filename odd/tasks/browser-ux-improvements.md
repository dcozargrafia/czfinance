# Browser UX improvements

Objective: Implement the improvements authorized from the local browser review. Branch: `feat/browser-ux-improvements` (base `fef3465`).
Delivery: local Conventional work-unit commits, `ask-on-risk` → `stacked-to-main` over the current integration base (`develop`, `fef3465`). Verification: `node:test`, root check-types/test/build, and `agent-browser` on isolated local D1.

## Specs

- **S1 — Budget status.** The approved review called for **«Excedido por US$55,05»** instead of «Cerca del tope» and «Falta −55,05 US$» after exceeding a limit. Show a positive overage in the existing currency; preserve under-limit and near-limit behavior. No API changes.
- **S2 — Expected income.** **«Gestionar ingresos esperados desde Recurrentes.»** Keep one management view for expected (not received) income. Preserve old `/incomes` links.
- **S3 — Quick operation.** **«Usar el `+` para Gasto, Ingreso y Transferencia.»** Reuse existing forms; show essential fields first on mobile and place nonessential fields in «Más detalles». Keep edit and import behavior.
- **S4 — Planning.** **«Conectar Calendario, Recurrentes y Movimientos, no fusionarlos.»** Make «cuánto pagué y cuánto queda pendiente» visible, with explicit period semantics and separate currencies; link to the relevant views. Do not count skipped bills as paid.
- **S5 — First use.** Offer «un primer movimiento o un saldo inicial, sin sumar otro paso obligatorio» using the wallet already created by onboarding. No new wallet and no changes to the setup wizard sequence.

## Tasks

- [x] **T1** · S1 · inline, isolated presentation fix · `b4df2f4`
- [x] **T2** · S2 · inline, small routing slice · `7e7de80`
- [x] **T3** · S3 · inline, shared form compatibility · `c75bcbe`; native review blocked before START
- [ ] **T4** · S4 · route to decide from occurrence and ledger evidence · pending
- [ ] **T5** · S5 · inline unless scope expands; reuse existing forms · pending

## Log

- **L1:** Bueno, continua con las revision de la app, haz los ajustes, mejoras y demas
- **L2:** Earlier approval: “Iniciemos con los cambios que dices”. Source: local `screenshots/dqfinance/ux-review.md`, with verified browser evidence. Preserve the pre-existing skills changes outside this feature.
- **L3:** Read-only map: the full income manager already lives in Recurrentes; old route can redirect. Compose the operation chooser at the shell or transfers layer, not inside transactions. Scheduled estimates are not settled amounts. Onboarding already creates the primary wallet.
- **L4:** T1 browser RED: US$211.80 spent against US$100 showed negative remaining and “CERCA DEL TOPE”. GREEN: positive US$111.80 overage; US$38.20 remaining with a US$250 limit still reports near. Two focused tests and changed React Doctor scan passed; native assessment medium/under-budget. T2 RED: `/incomes` still loads a second management page.
- **L5:** T2 GREEN: `/incomes` redirects to the visible `#expected-incomes` section, and a created income survived reload. Types and the staged React Doctor and file-size checks passed. The shared monthly-total display was extracted when the size check rejected its parent file. The first two commits contain 141 authored changed lines; choose the chain strategy before the next commit. T3 baseline: mobile `+` shows only Gasto and Ingreso, and none of the optional details collapse.
- **L6:** T3 browser GREEN: at 390×844 all three options and the expense submit button are visible with details collapsed. An optional title survived closing the disclosure and saving. A US$7.25 quick transfer appeared in Transfers; the legacy edit form prefilled the new expense and saved an amount change to US$10.50. Root `pnpm check-types`, `pnpm test`, and `pnpm build` passed; staged React Doctor scored 100. T3 risk item 3: the component is also used by legacy edit and contact-prefilled forms. Verification pending; dev-mode runtime exposed a fragment instrumentation warning on legacy form rendering.
- **L7:** Independent verification found no mobile blockers and flagged inconsistent global actions at desktop and tablet sizes. One correction unified both global entry points and left compact details to the bottom-bar flow; the details wrapper no longer exposes a fragment to dev instrumentation. Parent rechecked desktop transfer choice, saved a US$31 quick income on mobile, and verified full legacy edit and contact-prefill fields with no browser errors. Final staged React Doctor 100, size guard, types, suite and build passed. T3 adds 195 authored changed lines, totaling 336 before T4–T5. Need the chain strategy before committing this slice. No PR or publication authorized.
- **L8:** User selected “Apilar hacia la base”. Prepare local slice refs in order; this choice is not authorization to publish.
- **L9:** Local stack: `feat/ux-budget-status` → `b4df2f4`; `feat/ux-expected-income` → `7e7de80`; `feat/ux-quick-operation` → `c75bcbe`. Native assess on `fef3465..c75bcbe` returned high/due (risk item 3). STATUS stopped before START on an explicit untracked selection. It offered a schema-bound input but the submitted JSON did not satisfy the exact schema; no review transaction, consent, or approval was created. Preserve the two unrelated untracked skills and tracked skills-lock edit. Resume with the exact supported selection input; T4–T5 remain pending.
