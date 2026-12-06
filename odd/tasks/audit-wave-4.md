Objective: Execute Wave 4 of the DQFinance audit (non-blocking Web Push via `waitUntil`, public auth-config fast-path, MCP 1-query guest+locale, Overview parallel prefetch, `Intl` formatter cache, contact comparison cap, scoped TanStack Query invalidations, push/webhook mount dedup, and lazy transaction form).
Branch: `perf/audit-wave-4` (from `perf/audit-wave-2`) | Delivery strategy: `ask-on-risk` | Forecast: ~350 authored lines
Runner: `pnpm check-types && pnpm test && pnpm build` (focused: `node --test <file>.test.ts`)

## Specs

- **S1 — Worker & API latency (Web Push `waitUntil`, public `auth-config`, MCP single query)**
  - `apps/api/src/features/push/send-push.ts`: Add per-endpoint fetch timeout (`AbortSignal.timeout(5_000)`) and send in small bounded batches (e.g., 5) instead of unbounded `Promise.all`.
  - `apps/api/src/features/transactions/{transactions.routes,transactions.tools}.ts`, `apps/api/src/features/mcp/{mcp-context,mcp.routes}.ts`: Schedule best-effort `sendPush` via `waitUntil` (with safe fallback when `executionCtx` is unavailable in tests, catching/logging errors inside the scheduled task) so REST and MCP transaction writes return immediately.
  - `apps/api/src/index.ts`: Mount `/api/auth-config` before middleware that eagerly constructs D1 + Better Auth.
  - `apps/api/src/features/mcp/{mcp.routes,guest-access}.ts`: Combine MCP guest eligibility check + user `locale` lookup into one D1 query, preserving missing-user and guest denial.
  - Checks: `node:test` regressions + API `tsc`.

- **S2 — Overview parallel loading, mount dedup & lazy transaction form**
  - `apps/web/src/routes/_app.tsx`: Skip `POST /api/webhooks/check` on shell mount when `reminderLeadDays` is null or `<= 0`.
  - `apps/web/src/features/settings/push-api.ts`: At boot, skip `PUT /api/push/subscriptions` when the current browser subscription endpoint+keys already match the last synced subscription for the signed-in account; keep explicit `enablePush` unchanged.
  - `apps/web/src/routes/_app/overview.tsx`, `apps/web/src/features/balances/overview-page.tsx`, `apps/web/src/features/spending/{forecast-chart,forecast-chart-graph}.tsx`: Start critical Overview queries (balances, safe-to-spend, forecast, recent transactions) in parallel earlier (client loader or pre-gate hooks), and kick off forecast data fetch before the lazy Recharts chunk loads; preserve onboarding redirect and existing visual layout.
  - `apps/web/src/features/transactions/{new-transaction-dialog,new-transaction-form}.tsx`: Lazy-load the heavy transaction dialog form body so `_app.tsx` doesn't statically bundle the form before a dialog opens.
  - Checks: Web `tsc`, `pnpm build`, and headless Chromium render check if layout/routing changed.

- **S3 — `Intl` formatter caches, contact compare cap & list loop optimizations**
  - `apps/web/src/shared/{money,dates,zoned-day,currencies}.ts`: Cache `Intl.NumberFormat`, `Intl.DateTimeFormat`, and `Intl.DisplayNames` / sorted currency option lists by locale/currency/tz/options (matching `money.ts` compact cache), preserving exact outputs.
  - `apps/web/src/routes/_app/contacts.tsx` & `apps/web/src/features/counterparties/contacts-page.tsx`: Deduplicate and cap compared contact IDs to max 4 in URL parsing and UI selection.
  - `apps/web/src/features/counterparties/contact-page.tsx`, `apps/web/src/features/accounts/accounts-page.tsx`, `apps/web/src/features/transactions/transactions-page.tsx`: Hoist `Math.max` out of bar `.map`, index balances in `Map`s once, and push into day buckets instead of spreading per row.
  - Checks: RED/GREEN `node:test` tests + Web `tsc`.

- **S4 — Scoped query invalidations & `auth-config` staleTime**
  - `apps/web/src/features/transactions/{transactions-api,import-page}.tsx`: Move import dry-run preview off the `['transactions', ...]` query key prefix (e.g. `['import-preview', ...]`) so transaction/push invalidations never re-POST CSV dry-runs.
  - `apps/web/src/features/settings/settings-page.tsx`: Scope timezone-change invalidation to date/timezone-dependent query prefixes instead of blanket `invalidateQueries()`.
  - `apps/web/src/features/auth/sign-in-form.tsx`: Set a long `staleTime` (e.g. `5 * 60_000` or `Infinity`) on deploy-level `auth-config`.
  - Checks: Web `tsc`, `pnpm test`.

## Tasks

- [x] **T1** (S1) — Non-blocking Web Push (`waitUntil`), fast-path `auth-config` & 1-query MCP guest+locale | Route: `delegated (hc opencode gpt-6.2-sol#medium, parallel disjoint)` | Status: done (86 focused tests pass, API tsc default + ES2022 pass) | Commit: `9c10698`
- [x] **T2** (S2) — Overview parallel prefetch, webhook/push mount dedup & lazy transaction form | Route: `delegated (hc opencode gpt-6.2-sol#medium, parallel disjoint)` | Status: done (production chunks + mocked push dedup verified) | Commit: `a55c529`
- [x] **T3** (S3) — `Intl` formatter caches, contact compare cap (≤4) & list loop micro-opts | Route: `delegated (hc opencode gpt-6.2-sol#medium, parallel disjoint)` | Status: done (39 focused tests + 2 contact checks pass, web tsc pass) | Commit: `7d37aad`
- [x] **T4** (S4) — Scoped query invalidations (import-preview, timezone) & `auth-config` staleTime | Route: `delegated (hc opencode gpt-6.2-sol#medium, parallel disjoint)` | Status: done (QueryClient smoke + React Doctor clean on scope) | Commit: `b347b76`
- [x] **T5** (S1–S4) — Full seam verification (`pnpm check-types && pnpm test && pnpm build`) & work-unit commits | Route: `inline (orchestrator)` | Status: done (444 API + 71 Web + 5 script = 520/520 pass, client+SSR build pass) | Commit: `perf/audit-wave-4`

## Log

- **L1 (2026-11-29):** User authorized Wave 4 (`"si, sigue con wave 4"`). Created branch `perf/audit-wave-4` stacked on `perf/audit-wave-2`. Split Wave 4 into 4 strictly disjoint parallel `hc` OpenCode (`openai/gpt-6.2-sol#medium`) units (`T1`–`T4`).
- **L2 (2026-11-29):** All 4 parallel workers completed strictly within allowed edit surfaces. Verified calendar queryKey (`['transactions', 'calendar', range]`) is covered by scoped timezone invalidation. Full verification passed (`pnpm check-types && pnpm test && pnpm build`: 444 API + 71 Web + 5 script = 520/520 passed; client + SSR builds clean; zero `.only`; all authored files ≤ 20,000 bytes). Committed 4 work-unit slices (`9c10698`, `a55c529`, `7d37aad`, `b347b76`) on `perf/audit-wave-4`. Risk: none (preserves all auth/ownership/guest checks, visual layout unchanged, and `waitUntil` degrades safely inline when `executionCtx` is absent).
