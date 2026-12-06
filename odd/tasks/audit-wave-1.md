Objective: Execute Wave 1 of the DQFinance audit (D1 100-bind safety, SQL transfer-type filter, credit-card recurring exclusion in cash calculators, source-filtered `/transactions` URL, CSV sign/type safety, and foreign recurring confirmation on Web).
Branch: `fix/audit-wave-1` (from `develop`) | Delivery strategy: `ask-on-risk` | Forecast: ~350 authored lines
Runner: `pnpm check-types && pnpm test && pnpm build` (focused: `node --test <file>.test.ts`)

## Specs

- **S1 — D1 100-bind safety (transactions search, import, settings)**
  - `apps/api/src/features/transactions/{search-terms,search-filter,list-transactions,summarize-transactions}.ts`: Bound transaction search terms (cap ≤ 6 terms and UTF-8 LIKE pattern byte length ≤ 50, or reduce SQL binds) with explicit Zod validation error instead of silently dropping words, so both `listTransactions` and `summarizeTransactions` never exceed D1's 100-parameter or 50-byte LIKE limits.
  - `apps/api/src/features/transactions/import-transactions.ts`: Chunk distinct category ID lookups (≤ 99 IDs per query, or single `json_each` bind) so 100+ distinct category IDs work in both `dryRun` and commit without exceeding D1's 100-bind limit.
  - `apps/api/src/features/settings/update-settings.ts`: Cap currencies to 20 (matching onboarding), validate `primaryCurrency` membership before any DB writes, combine scalar `userSettings` updates into a single `UPDATE`, and write scalar + currency changes atomically via `db.batch`.
  - Checks: RED/GREEN `node:test` regressions covering search (7+ terms / long UTF-8 term), import (100+ distinct category IDs), and settings (21+ currencies & invalid primary currency leaving scalars unchanged).

- **S2 — SQL transfer-type filter & credit-card recurring bills exclusion**
  - `apps/api/src/features/transfers/list-transfers.ts`: Push `input.type` (`own_same_bank`, `own_other_bank`, `withdrawal`, `deposit`, `cash_exchange`, `card_payment`) into SQL `WHERE` before `ORDER BY` / `LIMIT`, matching `transferType` semantics exactly; skip the FX query when `rows.length === 0`.
  - `apps/api/src/features/spending/{get-safe-to-spend,get-forecast}.ts`: Exclude credit-card-funded recurring expenses (`card.kind = 'credit'`) from cash `bills` (both `pendingBillsCents` and `yearlySetAsideCents` in safe-to-spend, and `bills` in forecast), preserving debit-card, product, and cash-wallet recurring bills.
  - Checks: RED/GREEN `node:test` regressions for a matching transfer older than the first unfiltered page and for credit-card vs cash/debit recurring bills in safe-to-spend and forecast.

- **S3 — Web `/transactions?source=...` double-fetch & CSV sign/type safety**
  - `apps/web/src/features/transactions/{transactions-page.tsx,source-param.ts}`: Parse validated `product:<id>`, `cash_wallet:<id>`, or `card:<id>` directly from `search.source` for `useTransactions(...)` immediately on mount; use `useSources()` only for picker/chip display labels.
  - `apps/web/src/features/transactions/{csv.ts,import-page.tsx}`: Normalize Unicode minus (`−` U+2212, etc.) to ASCII `-` before sign/amount parsing so `−50.00` imports as expense; when an explicit type column is mapped and contains a non-empty unrecognized value, surface a row error instead of silently falling back to amount sign.
  - Checks: RED/GREEN `node:test` unit tests for `source-param` parsing and `csv.ts` Unicode minus + unrecognized mapped type handling.

- **S4 — Web foreign-currency recurring confirmation**
  - `apps/web/src/features/recurring-expenses/{recurring-expenses-api.ts,recurring-page.tsx}` & `apps/web/src/features/balances/overview-page.tsx`: Support `primaryAmount` in `useConfirmRecurringExpense` and show the card-currency purchase-day value input (reusing `m.label_primary_amount`) in both confirmation UIs whenever the recurring bill's currency differs from its credit card's currency.
  - Checks: `pnpm check-types`, `pnpm test`, `pnpm build` (and browser check if UI layout changed materially).

## Tasks

- [x] **T1** (S1) — D1 100-bind safety for search, import, and settings | Route: `delegated (hc opencode gpt-6.2-sol#medium, parallel disjoint)` | Status: done (RED 15p/8f → GREEN 23p/0f) | Commit: `15f6e6b`
- [x] **T2** (S2) — SQL transfer-type filter & exclude credit-card recurring bills from cash calcs | Route: `delegated (hc opencode gpt-6.2-sol#medium, parallel disjoint)` | Status: done (RED 23p/4f → GREEN 27p/0f) | Commit: `876d8eb`
- [x] **T3** (S3) — Web source URL parsing & CSV Unicode minus / explicit type validation | Route: `delegated (hc opencode gpt-6.2-sol#medium, parallel disjoint)` | Status: done (RED 9p/6f → GREEN 15p/0f) | Commit: `4177bce`
- [x] **T4** (S4) — Web foreign-currency recurring confirmation (`primaryAmount`) | Route: `delegated (hc opencode gpt-6.2-sol#medium, parallel disjoint)` | Status: done (recurring tests 5/5 + Chromium desktop/mobile FX & non-FX check) | Commit: `4798369`
- [x] **T5** (S1–S4) — Seam verification (`pnpm check-types && pnpm test && pnpm build`) & work-unit commits | Route: `inline (orchestrator)` | Status: done (427 API + 65 Web + 5 script = 497/497 pass, client+SSR build pass) | Commit: `fix/audit-wave-1`

## Log

- **L1 (2026-11-29):** User authorized Wave 1 (`"vamos por el wave 1"`) following the 3-pillar audit in `audit-report.md`.
- **L2 (2026-11-29):** Created branch `fix/audit-wave-1` from `develop`. Re-installed missing root `node_modules` from local pnpm store and started baseline `pnpm test`. Split Wave 1 into 4 strictly disjoint parallel `hc` OpenCode (`openai/gpt-6.2-sol#medium`) units (`T1`–`T4`).
- **L3 (2026-11-29):** All 4 parallel workers completed strictly within their allowed edit surfaces. Full verification passed (`pnpm check-types && pnpm test && pnpm build`: 427 API + 65 Web + 5 script tests = 497/497 passed; client + SSR production builds clean; zero `.only` tests; all files ≤ 20,000 bytes). Committed 4 work-unit slices (`15f6e6b`, `876d8eb`, `4177bce`, `4798369`) on `fix/audit-wave-1`. Risk: none (additive input guards, SQL pushdown matching existing predicate semantics, and UI confirmation input matching existing API contract).
