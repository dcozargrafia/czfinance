Objective: Execute Wave 2 of the DQFinance audit (additive composite SQLite/D1 indexes + hot query optimizations across card cycles, transfers, counterparties, budgets, spending, balance history, and daily cron reminders — zero behavior/formula changes).
Branch: `perf/audit-wave-2` (from `fix/audit-wave-1`) | Delivery strategy: `ask-on-risk` | Forecast: ~450 authored lines (excl. generated migration snapshot)
Runner: `pnpm check-types && pnpm test && pnpm build` (focused: `node --test <file>.test.ts`)

## Specs

- **S1 — Additive composite SQLite/D1 indexes (1 Drizzle migration)**
  - Add targeted composite indexes to schemas:
    - `accounts/account.schema.ts`: `(user_id, created_at)` on `bank`, `bank_account`, `product`, `card`, `cash_wallet`.
    - `counterparties/counterparty.schema.ts`: `(user_id, name)` on `counterparty`.
    - `transactions/transaction.schema.ts`: `(counterparty_id, user_id, occurred_at)`, `(transfer_id, user_id)`, `(card_id, user_id, occurred_at)`, `(category_id, user_id, occurred_at)`.
    - `transfers/transfer.schema.ts`: `(user_id, to_card_id, received_currency, received_at)` (and optional partial index `(user_id, sent_at) WHERE received_at IS NULL` if Drizzle generates clean SQLite SQL).
    - `recurring-expenses/recurring-expense.schema.ts`: `(category_id, user_id)`.
    - `documents/document.schema.ts`: `(user_id, created_at, id)`.
  - Run `db:generate` to create `0018_*.sql` + snapshot + journal. Migration MUST be strictly additive `CREATE INDEX` statements only (never modify `0000`–`0017`, never drop/recreate tables).
  - Checks: Replay all migrations in memory (`fake-d1.test.ts` + `EXPLAIN QUERY PLAN` verification), API `tsc`.

- **S2 — Card cycles N+1, transfer FX bounding, single card lookup & counterparty batching**
  - `card-statements/list-card-cycles.ts`: Eliminate per-card N+1 charge queries and full-history payment/statement scans using batched/grouped SQL `SUM`s and latest-statement selection, preserving exact timezone cutoffs and `remainingCents`.
  - `card-statements/record-card-statement.ts`: Collapse duplicate card read into a single owned query.
  - `transfers/list-transfers.ts`: Bound FX transaction query to current page transfer IDs safely under D1's 100-bind limit (e.g., `json_each` single bind or ≤ 97-ID chunks; verify with `fake-d1`).
  - `counterparties/get-counterparty.ts`: Run independent aggregate queries concurrently (`Promise.all` / `db.batch`).
  - Checks: RED/GREEN `node:test` regressions + API `tsc`.

- **S3 — Budgets, spending & savings-goals query bounding and deduplication**
  - `budgets/list-budgets.ts`: Early-return when user has no budgets; compute non-installment expenses via SQL `SUM` restricted to budgeted categories/currencies; query installment expenses separately with a conservative 24-month lookback lower bound.
  - `spending/{get-safe-to-spend,get-forecast}.ts`, `savings-goals/list-goals.ts`, `expected-incomes/list-expected-incomes.ts`: Bound installment reads to the conservative 24-month lookback window; compute ordinary monthly expenses in SQL `SUM` in `get-safe-to-spend.ts`; pass pre-resolved settings/date into nested `listGoals` / `listExpectedIncomes` (optional param) to avoid duplicate `getSettings` reads; parallelize independent reads; scope `listGoals` contributions to active/owned goals.
  - **Invariant:** Keep all financial formulas and outputs 100% identical (formula changes are reserved for Wave 3).
  - Checks: `node:test` regressions + API `tsc`.

- **S4 — Ledger projection, single-sort balance history & cron reminder query budget**
  - `balances/{compute-balances,get-balances,get-balance-history,balances.tools}.ts`: Project only needed ledger columns in `getLedger`; implement single-sort cumulative multi-date replay for `getBalanceHistory` so up to 24 month-end points don't re-sort & re-replay from scratch each time (100% identical results on backdated adjustments, in-transit transfers, foreign card cost basis); avoid redundant `listAccounts` reload in `balances.tools.ts` where ledger already holds card/product metadata.
  - `scheduled/run-scheduled.ts` & `webhooks/check-due-bills.ts`: Exclude guests in cron candidate SQL and pass cron-loaded `timezone`/`reminderLeadDays` into `checkDueBills` (keeping HTTP route guard intact) to cut per-user D1 reads from 4 to 1 on zero-due users; batch successful bill reminder updates while preserving delivery-before-mark semantics; cap per-invocation candidate batch size cleanly.
  - Checks: `node:test` regressions + API `tsc`.

## Tasks

- [x] **T1** (S1) — Additive composite indexes & generated Drizzle migration `0018` | Route: `delegated (hc opencode gpt-6.2-sol#medium, parallel disjoint)` | Status: done (14 additive `CREATE INDEX`, 19 migrations replayed, EXPLAIN verified) | Commit: `c6af3bd`
- [x] **T2** (S2) — Card cycles N+1, transfer FX bounding, card lookup & counterparty batching | Route: `delegated (hc opencode gpt-6.2-sol#medium, parallel disjoint)` | Status: done (RED 4f → GREEN 66/66, 100-row fake-D1 FX verified) | Commit: `79094ea`
- [x] **T3** (S3) — Budgets/spending SQL sums, 24-mo installment bound & settings dedup | Route: `delegated (hc opencode gpt-6.2-sol#medium, parallel disjoint)` | Status: done (125/125 focused tests pass, zero formula changes) | Commit: `f1e73e1`
- [x] **T4** (S4) — Narrow ledger projection, single-sort history & cron reminder budget | Route: `delegated (hc opencode gpt-6.2-sol#medium, parallel disjoint)` | Status: done (85/85 focused tests pass + inline ES2022 fix replacing `Map.groupBy` in `balances.tools.ts`) | Commit: `406822a`
- [x] **T5** (S1–S4) — Full seam verification (`pnpm check-types && pnpm test && pnpm build`), migration check & work-unit commits | Route: `inline (orchestrator)` | Status: done (439 API + 65 Web + 5 script = 509/509 pass, client+SSR build pass) | Commit: `perf/audit-wave-2`

## Log

- **L1 (2026-11-29):** User authorized Wave 2 (`"si continua con el wave 2, explicame que es lo de safe-to-spend?"`). Created branch `perf/audit-wave-2` stacked on `fix/audit-wave-1`. Split Wave 2 into 4 strictly disjoint parallel `hc` OpenCode (`openai/gpt-6.2-sol#medium`) units (`T1`–`T4`).
- **L2 (2026-11-29):** All 4 parallel workers finished strictly within allowed edit surfaces. Initial `pnpm check-types` caught `Map.groupBy` in `apps/api/src/features/balances/balances.tools.ts` under `apps/web`'s tsconfig target; fixed inline with a typed `Map` loop. Full verification then passed (`pnpm check-types && pnpm test && pnpm build`: 439 API + 65 Web + 5 script = 509/509 passed; client + SSR builds clean; zero `.only`; all authored files ≤ 20,000 bytes). Committed 4 isolated work-unit slices (`c6af3bd`, `79094ea`, `f1e73e1`, `406822a`) on `perf/audit-wave-2`. Risk: item 1 (additive `CREATE INDEX` migration `0018_curly_dark_beast.sql` — verified zero table drops/rebuilds and backward-compatible with previous Worker version; full 19-migration in-memory replay and `EXPLAIN QUERY PLAN` passed).
