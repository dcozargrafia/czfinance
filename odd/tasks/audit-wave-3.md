Objective: Execute Wave 3 of the DQFinance audit (financial & domain calculation coherence against D1–D16: product currency lock, chronological FX cost basis & BigInt rounding, `receivedAt >= sentAt`, consistent `as-of` now snapshots & closed statements, Web today-instant creation, backdated adjustment replayed balance, and user-confirmed real-cash `safe-to-spend` + reached active savings goal reservation + forecast same-day income & raw anchor).
Branch: `fix/audit-wave-3` (from `perf/audit-wave-4`) | Delivery strategy: `ask-on-risk` | Forecast: ~450 authored lines
Runner: `pnpm check-types && pnpm test && pnpm build` (focused: `node --test <file>.test.ts`)

## Specs

- **S1 — Product currency lock & backdated adjustment returned balance**
  - `apps/api/src/shared/http.ts` + `packages/i18n/messages/{en,es}.json`: Add `product_currency_locked` error code and EN/ES messages.
  - `apps/api/src/features/accounts/update-product.ts`: When changing `currency` on a product, reject with `AppError('product_currency_locked', 409)` if the product has any `transaction`, `balance_adjustment`, `transfer` (`fromProductId` or `toProductId`), or `card` (`productId`); pristine products may still change currency (preserving pocket rules).
  - `apps/api/src/features/balance-adjustments/adjust-balance.ts`: Return the replayed current balance/debt including the inserted adjustment row rather than `now + delta`, so backdated adjustments before a later observation report the true current balance.
  - Checks: RED/GREEN `node:test` regressions + API `tsc`.

- **S2 — Chronological FX cost basis, fee-only edit preservation, `receivedAt >= sentAt` & `BigInt` FX rounding**
  - `apps/api/src/features/transfers/fx-settlement.ts`: Use exact `BigInt` integer arithmetic with half-up rounding for `releasedBasis` so large cent products never lose precision past `Number.MAX_SAFE_INTEGER`.
  - `apps/api/src/features/transfers/{create-transfer,update-transfer,mark-transfer-received}.ts`:
    - Reject `receivedAt < sentAt` with `AppError('invalid_input', 400)` on create, update, and mark-received.
    - In `createTransfer`, price foreign card payment cost basis from the ledger at the settlement instant (`receivedAt ?? sentAt`, accounting for already-pending foreign payments on that card/currency so two pending payments cannot double-price the same debt).
    - In `updateTransfer`, preserve stored `costBasisCents` and linked FX entry on fee-only / note-only / date-only edits that don't alter monetary/currency/card terms; when monetary terms change, re-price at the settlement instant excluding the edited transfer.
  - Checks: RED/GREEN `node:test` regressions + API `tsc`.

- **S3 — Consistent `as-of` "now" balances, closed statements & Web today-instant creates**
  - `apps/api/src/features/balances/{compute-balances,get-balances}.ts`: Use exact `BigInt` rounding for foreign card adjustment cost-basis scaling and clear residual foreign cost basis when debt units reach zero; apply `asOf = now` (`new Date()`, optional override) in `getBalances` so future-dated movements/adjustments/receipts don't leak into current cash/debt.
  - `apps/api/src/features/card-statements/{record-card-statement,list-card-cycles}.ts`: Reject future `closedOn > today` (`AppError('invalid_input', 400)`); select only closed statements (`closedOn <= today`) and count only card payments with `receivedAt <= now`.
  - `apps/web/src/shared/dates.ts` & `apps/web/src/features/transactions/new-transaction-form.tsx`: When creating a date-only movement for today in the user's timezone, send the actual current instant (`new Date().toISOString()`) instead of zoned noon so same-day movements are never future-dated relative to `now`. Keep zoned noon for past/future dates.
  - Checks: RED/GREEN `node:test` regressions + API & Web `tsc`.

- **S4 — Confirmed `safe-to-spend`, reached savings goals & `forecast` alignment**
  - `apps/api/src/features/spending/{safe-to-spend,get-safe-to-spend,income-period}.ts`:
    - **User-confirmed rule 1 (real cash `safe-to-spend`):** `availableCents = inHandCents` only — do NOT add future `period.expectedCents` and do NOT add back cash/debit installment `futureCents` (installments stay in `spentCents` / monthly cap & budgets). Bound `monthExpenses` by `<= now`. Keep `period.end` and `period.daysLeft` ending at next payday.
    - **User-confirmed rule 2 (reached active savings goals stay reserved):** In `goalReservationCents`, when an active goal reaches 100% (`contributedCents >= targetCents`), keep `contributedCents` reserved (do not release it back into spendable cash while active).
  - `apps/api/src/features/savings-goals/{add-contribution,list-goals}.ts`: Reject future `contributedOn > today` (`AppError('invalid_input', 400)`); filter contribution sums to `contributedOn <= today` in `listGoals` and `getSafeToSpend`.
  - `apps/api/src/features/spending/get-forecast.ts` & `apps/api/src/features/expected-incomes/{list-expected-incomes,next-income-date}.ts`:
    - Preserve raw recurrence anchor (`nextOn` before rolling) so monthly expansion never drifts (`Jan 31 → Feb 28 → Mar 31`).
    - Project expected incomes strictly AFTER today (`date > today`) so today's booked income is never double-counted and overdue irregular income isn't re-projected daily.
    - Start forecast actual balance from `as-of now` (`computeBalancesAt(ledger, now)`) and cap pace at `now`.
  - Checks: Updated & new `node:test` suites covering every confirmed rule + API `tsc`.

## Tasks

- [x] **T1** (S1) — Product currency lock (`product_currency_locked`) & replayed backdated adjustment balance | Route: `delegated (hc opencode gpt-6.2-sol#medium, parallel disjoint)` | Status: done (RED 8p/7f → GREEN 15p/0f, i18n rebuilt) | Commit: `c407c05`
- [x] **T2** (S2) — Chronological FX cost basis, fee-only preservation, `receivedAt >= sentAt` & `BigInt` rounding | Route: `delegated (hc opencode gpt-6.2-sol#medium, parallel disjoint)` | Status: done (+ inline 1-line null-prototype fix in `update-transfer.test.ts:366`) | Commit: `eb477c9`
- [x] **T3** (S3) — Consistent `as-of` now balances/statements, zero-unit basis cleanup & Web today-instant | Route: `delegated (hc opencode gpt-6.2-sol#medium, parallel disjoint)` | Status: done (all balance, card-statement, and web date checks pass) | Commit: `03a1657`
- [x] **T4** (S4) — Real-cash `safe-to-spend`, reached active goal reservation, no future contributions & `forecast` alignment | Route: `delegated (hc opencode gpt-6.2-sol#medium, parallel disjoint)` | Status: done (all spending, forecast, savings-goals, and expected-incomes tests pass) | Commit: `99ab5e3`
- [x] **T5** (S1–S4) — Full seam verification (`pnpm check-types && pnpm test && pnpm build`) & work-unit commits | Route: `inline (orchestrator)` | Status: done (469 API + 71 Web + 5 script = 545/545 pass, client+SSR build pass) | Commit: `fix/audit-wave-3`

## Log

- **L1 (2026-11-29):** User confirmed both Wave 3 product rules (real-cash `safe-to-spend` without future `expectedCents`/`futureCents`, and keeping reached active savings goals reserved) and authorized Wave 3 (`"si, corrigelo como dijiste"`). Created branch `fix/audit-wave-3` stacked on `perf/audit-wave-4`. Split Wave 3 into 4 strictly disjoint parallel `hc` OpenCode (`openai/gpt-6.2-sol#medium`) units (`T1`–`T4`).
- **L2 (2026-11-29):** T1 reported done; T2–T4 finished writing code & tests just before hitting OpenAI ChatGPT quota on their final turn. Orchestrator audited all diffs against S1–S4, fixed one `node:sqlite` null-prototype assertion in `update-transfer.test.ts:366` inline, and verified `safe-to-spend-card.tsx` hides `futureInstallments` cleanly while showing informational `expectedIncome`. Full verification passed (`pnpm check-types && pnpm test && pnpm build`: 469 API + 71 Web + 5 script = 545/545 passed; client + SSR builds clean; zero `.only`; all authored files ≤ 20,000 bytes). Committed 4 work-unit slices (`c407c05`, `eb477c9`, `03a1657`, `99ab5e3`) on `fix/audit-wave-3`. Risk: item 3 (user-confirmed behavioral change to `safe-to-spend` available cash and reached active savings goal reservation, plus `product_currency_locked` 409 guard and `receivedAt >= sentAt` / `closedOn <= today` / `contributedOn <= today` validation guards — all requested and covered by 25 new/updated tests).
