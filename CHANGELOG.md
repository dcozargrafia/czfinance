# Changelog

All notable changes to DQFinance are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.1.0] - 2026-12-07

First versioned release promoting `develop` to `main`.

### Added

- **Superadmin console, registration modes, and invite-only sign-up** (`feat/superadmin-invites`, PR #56) — **Diego Quintana** (`@diegoquinfa`), **Daniel Cózar** (`@dcozargrafia`):
  - Added instance-level registration policy (`open`, `invite_only`, `closed`) and guest demo toggle (`demoEnabled`), manageable at `/admin`.
  - Added SHA-256-hashed invite links with expiration, max-use limits, optional email delivery, and email-restricted single-use invites.
  - Added automatic first-account superadmin bootstrap, `SUPER_ADMIN_EMAIL` support, user role/ban management, atomic concurrent invite-use capping, and role-change guards.
- **Light theme** (PR #54) — **Daniel Cózar** (`@dcozargrafia`):
  - Added a light theme with a two-palette token layer and a `ThemeToggle` switch in the app shell.
- **Debit card detail page** (PR #55) — **Diego Quintana** (`@diegoquinfa`):
  - Gave debit cards their own source detail page and simplified card face picker state.
- **Unified quick operation entry** (PR #18) — **Diego Quintana** (`@diegoquinfa`):
  - Unified quick transaction and transfer creation into a single operation dialog.
- **Repository versioning and release workflow** — **Diego Quintana** (`@diegoquinfa`):
  - Added lockstep SemVer (`0.1.0`) across all workspace manifests, `pnpm version:bump` (`scripts/version.mjs`), and release documentation in `docs/branching.md`.

### Changed

- **Navigation and page structure** (PR #51, PR #52) — **Diego Quintana** (`@diegoquinfa`):
  - Consolidated desktop rail, mobile tabs, and menu into a single navigation model (`apps/web/src/shared/navigation.ts`) and switched page `<Section>` headers to self-numbering.
  - Split oversized Settings, Recurring, and New Account pages into focused subcomponents with component smoke tests (`vitest` + Testing Library).
  - Moved expected income management under Recurring (`/recurring`) (PR #18).
- **Web state, routing, and boundaries** (PR #39, PR #40, PR #43, PR #44, PR #47) — **Diego Quintana** (`@diegoquinfa`):
  - Centralized TanStack Query keys and the mutation invalidation graph (`query-keys.ts`, `invalidation.ts`).
  - Moved the app shell session gate into TanStack Router `beforeLoad` with dedicated error and not-found route states.
  - Enforced web feature import boundaries in CI (`boundaries.test.ts`), consumed shared API constants (`@dqfinance/api/constants`), encapsulated user timezone state, and removed unused runtime dependencies.
- **API architecture and boundaries** (PR #42, PR #45, PR #46, PR #48) — **Diego Quintana** (`@diegoquinfa`):
  - Enforced API feature dependency order in CI (`feature-boundaries.test.ts`), untangled MCP/accounts edges, and moved push notification orchestration into use cases.
  - Decoupled public routes (`/api/auth-config`) from Better Auth bootstrap and removed Hono types from use cases and `shared/errors.ts`.
  - Added HTTP wiring, onboarding, cross-tenant ownership, and `queryParams` test harnesses.

### Performance

- **Database and API** (PR #36, PR #37, PR #49) — **Diego Quintana** (`@diegoquinfa`):
  - Added composite D1 indexes for accounts, transactions, transfers, and documents.
  - Eliminated card-cycle N+1 queries, aggregated budgets and spending in SQL, bounded transfer FX lookups and installments, narrowed ledger projections, and batched contact aggregates.
  - Moved Web Push delivery to `waitUntil` with timeouts/batches, single-pass forecast projection, and cents-only internal views.
- **Web** (PR #37) — **Diego Quintana** (`@diegoquinfa`):
  - Prefetched Overview in parallel, deduplicated shell boot checks, lazy-loaded the transaction form, cached `Intl` formatters, capped contact comparison at 4, isolated `import-preview` query keys, and scoped timezone invalidations.

### Fixed

- **Auth, invites, and session handling** (PR #44, PR #56, `feat/superadmin-invites`) — **Daniel Cózar** (`@dcozargrafia`), **Diego Quintana** (`@diegoquinfa`):
  - Capped invite uses under concurrent sign-ups and guarded user role updates against self-demotion/unauthorized changes (**Daniel Cózar**).
  - Refetched `auth-config` when sign-up fails due to a registration policy change, and redirected out of the shell when a settings refetch discovers an expired session (**Diego Quintana**).
- **Ledger, FX, balances, and spending** (PR #35, PR #38, PR #18) — **Diego Quintana** (`@diegoquinfa`):
  - Enforced D1 100-bind limits in search, import, and settings; filtered transfer types in SQL; excluded credit recurring bills from cash.
  - Fixed chronological BigInt FX cost basis, receipt ordering, FX preservation on fee edits, product currency locking once used, and replayed balances on backdated adjustments.
  - Enforced as-of-now balance snapshots, closed statements, today-instant web entries, safe-to-spend based on real cash with reached goals reserved, purchase-day `primaryAmount` for foreign recurring bills, and clearer exceeded-budget amounts.
- **API resilience, MCP, and CSV import** (PR #35, PR #41, PR #50) — **Diego Quintana** (`@diegoquinfa`):
  - Returned structured localized `AppError` responses from MCP tools.
  - Hardened R2 document storage ordering, added structured JSON error logging with request IDs, and injected clocks for deterministic tests.
  - Parsed transaction source filters immediately and guarded CSV signs and types on import.

### Contributors

- **Diego Quintana** (`@diegoquinfa`)
- **Daniel Cózar** (`@dcozargrafia`)
