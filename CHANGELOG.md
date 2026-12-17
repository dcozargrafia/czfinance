# Changelog

All notable changes to CZFinance are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.5.0] - 2026-12-17

### Added

- **Categories in the bank inbox** (PR #44) — **Daniel Cózar** (`@dcozargrafia`):
  - The inbox suggests a category per pending bank movement from accepted movements of the same counterparty (normalized name or digitless concept; most used, most recent on a tie; same kind; never a system category), with no suggestion on transfer legs.
  - Rows that can take a category have a picker of their kind showing the suggestion marked "Suggested", and ticking rows offers a bulk picker per kind; choices live on screen only, so a reload restores suggestions.
  - `POST /api/bank-sync/inbox/accept` accepts optional `categoryIds` and checks ownership and kind before booking anything, refusing the request with `404 category_not_found` or `400 category_kind_mismatch`.

## [0.4.0] - 2026-12-17

### Added

- **Spending by category** — **Daniel Cózar** (`@dcozargrafia`):
  - Added `/spending` ("Gasto por categoría" / "Spending by category"), with one section per currency, each category largest first with its mark, amount, share, a hairline bar and the change against the previous month as text, a row link to `/transactions` filtered by that category for the month, month navigation in the URL and the installments note under the list; backed by `GET /api/spending/by-category` and the read-only `spending_by_category` MCP tool.

### Changed

- **"Available" no longer counts what is set aside** — **Daniel Cózar** (`@dcozargrafia`):
  - The money a savings or investment product holds, and the money in a pocket under one, is no longer part of what `GET /api/spending/safe-to-spend` calls available: disponible is patrimonio minus what is set aside. Net worth, the balances of every account and the forecast keep counting them, and the endpoint's answer gains `setAsideCents` and `setAside` beside an unchanged `available`.
  - A pending recurring transfer into a set-aside product still lowers what is available; one coming out of a set-aside product into a spendable one now adds to it when it falls due, so the whole rule holds.
  - The forecast, which draws what every account and wallet holds, no longer subtracts a pending transfer toward a savings or investment product: a transfer between the user's own accounts never bends its line now.
  - The safe-to-spend card names the amount set aside under the days left, beside the available one ("Set aside in savings and investments: `X`" / "Apartado en ahorro e inversión: `X`").
- **The daily run serves more users** (PR #40) — **Daniel Cózar** (`@dcozargrafia`):
  - Guest cleanup is one `db.batch()`, which D1 counts as one query against its per-invocation limit, so it now reserves 1 query instead of one per guest-owned table. Each daily run now checks 7 bill reminders, 2 consent-expiry reminders and 4 bank syncs instead of 3, 1 and 1, still within 50 queries, and a new user-owned table no longer shrinks them.

### Fixed

- **The bottom bar no longer covers content on phones** (PR #42) — **Daniel Cózar** (`@dcozargrafia`):
  - The signed-in shell is a full-height column: the content scrolls in its own area and the bottom bar with its `+` takes its own row, so at 390 px it no longer sits on row actions such as "Eliminar".
- **Dead push devices cost one query** (PR #40) — **Daniel Cózar** (`@dcozargrafia`):
  - Every subscription that answered `410 Gone` is deleted in one statement, so a user with several dead devices can no longer push the daily run past 50 queries.

## [0.3.0] - 2026-12-13

### Added

- **Public privacy and terms pages** (PR #31, PR #32) — **Daniel Cózar** (`@dcozargrafia`):
  - Added `/privacy` and `/terms`, public and readable signed out, mirrored in English and Spanish and linked from the landing footer next to Repository and License: what the instance stores, what it sends to whom under PSD2, where it runs, and how data is deleted.
  - Filled the operator details the pages needed to be truthful: the contact email and the jurisdiction (Spain, `España`).
- **Sync one account on demand** (PR #29) — **Daniel Cózar** (`@dcozargrafia`):
  - Added a per-account "Sync now" button and `POST /api/bank-sync/links/:id/sync`, which syncs one mapped account and answers whether it brought movements to the inbox or nothing new.
  - Both fetches a person starts, mapping an account and the button, now send the PSU headers the bank declares in `GET /aspsps`, so they do not spend the daily background allowance; the cron sends none.
  - Translated the bank's `422 PSU_HEADER_NOT_PROVIDED` and `429 ASPSP_RATE_LIMIT_EXCEEDED` into messages that say what to do, logging only the status and the error name.
- **A movement becomes a transfer** (PR #30) — **Daniel Cózar** (`@dcozargrafia`):
  - Added converting one movement, or merging an expense with its income, into a transfer between the reader's own accounts, from the movements table, the movement detail sheet and the bank-sync inbox, with Undo; migration 0026 keeps the original rows in `converted_from` so Undo can restore them.
  - Refused with one error code each for a card charge, an installment purchase, a recurring-linked movement and a commission or FX line that already hangs off a transfer.
  - Added booking an inbox row as a transfer when the other side never syncs, pairing two inbox rows by hand, and absorbing a leg that arrives later into the transfer already written (migration 0027).
  - Added `convert_to_transfer` and `undo_transfer_conversion` to the MCP tools.
- **Recurring transfers between own accounts** (PR #33, PR #34, PR #35) — **Daniel Cózar** (`@dcozargrafia`):
  - Added the recurring transfer model and migration 0028, with create, list, confirm, skip and delete; a confirm or skip advances the due date behind a guarded update, so a second confirm answers `409 recurring_transfer_already_confirmed` rather than writing a second transfer, and the amount stays editable for that one occurrence.
  - Added inbox recognition of a due recurring transfer: a match advances it and stamps `transfer.recurring_transfer_id`, but nothing is booked on its own, and an ambiguous match moves nothing.
  - Added the `recurring_transfer.due` webhook in the same pass as bills, with a stable delivery id.
  - Added converting a recurring expense into a recurring transfer and answering what its past movements become: keep them as expenses, or convert them too, at most 18 and all-or-nothing, previewed first with their count and total. The expense is deactivated and its movements unlinked, which lifts the `transaction_recurring_not_convertible` refusal for them, and a date already announced as a bill is not announced again.
  - Added the MCP tools `list/create/confirm/skip/delete_recurring_transfer` and `convert_recurring_expense`.
  - Added the web screens on `/recurring`: create and delete, confirm or skip a due transfer, and convert a recurring expense behind a live preview of the movements that would be rewritten.

### Changed

- **Safe to spend subtracts a pending recurring transfer toward a set-aside account** (PR #33) — **Daniel Cózar** (`@dcozargrafia`):
  - The available amount now subtracts any pending recurring transfer toward a set-aside account, meaning a savings or investment product or a pocket under one. A transfer between two spendable accounts, or to cash, changes nothing, and set-aside balances still count as available.
- **The scheduled jobs fit their budget** (PR #33) — **Daniel Cózar** (`@dcozargrafia`):
  - The bank-consent reminder works again: its budget derived to 0 on `develop`, so it was silently off, and it now always keeps one slot.
  - Bank sync drops from 2 to 1 account per run, and due-date reminders from 4 to 3 users per run, because a user can now owe a bill and a transfer announcement in the same run; a run never exceeds 50 subrequests.
- **Converting a movement deletes it and writes a transfer** (PR #30) — **Daniel Cózar** (`@dcozargrafia`):
  - The movement is deleted and the transfer written, the only way a converted movement stops counting as income or expense without touching balances, spending, budgets, the dashboard or the calendar (design D3); Undo restores the movement.
  - The dialog states what a conversion loses, its category and its counterparty, and the destination picker never offers the movement's own account.

### Fixed

- **The first bank fetch survives a reload** (PR #28) — **Daniel Cózar** (`@dcozargrafia`):
  - The first 90-day fetch is also handed to the Worker's `waitUntil`, so an invocation the browser cancelled during a 15–19 s fetch no longer loses everything; `bank_sync.first_fetch_started` and `first_fetch_finished` make a runtime cut visible, and the paths that used to end silently now end with `outcome: failed`.
  - "Synced" now only appears when a fetch actually landed: the connections endpoint exposes `syncedThrough`, and a mapped account without one reads "First sync pending".
- **An inbox-born transfer is undone, never deleted** (PR #30) — **Daniel Cózar** (`@dcozargrafia`):
  - Deleting one directly is refused with `transfer_from_inbox_use_undo`: its `transfer_id` is `ON DELETE SET NULL`, so a plain delete would silently drop the money from the ledger. Undo is the way.
- **Recurring transfers keep their dates straight** (PR #34) — **Daniel Cózar** (`@dcozargrafia`):
  - Undoing an inbox transfer that recognized a recurring transfer puts `next_due_on` back to the date it paid, guarded on the value read and only while that date is still inside the recognition window, so a later confirm or skip is never rewound.
  - Converting an income with another user's card now answers `404 source_not_found` instead of `400 transfer_conversion_card_origin`, which reveals less.

## [0.2.0] - 2026-12-11

### Added

- **CZFinance brand** (PR #19, PR #20) — **Daniel Cózar** (`@dcozargrafia`):
  - Added the cz monogram and its `CZFinance` lockup from the cozar brand kit, rendered inline by `Logo` and `LogoMark` so the mark follows the reader's theme, with the favicon, the Apple touch icon and the 512 px icon drawn from them.
  - Regenerated `og.png` and the landing screenshots with the new brand.
  - Added `TRADEMARKS.md`: the CZFinance and cozar names, logos and icons are trademarks and are not covered by the MIT License.
- **Period partials under period totals** (`feat/cozar-traits`, PR #17, PR #18) — **Daniel Cózar** (`@dcozargrafia`):
  - Added the change of each period total against the previous period under its amount, in mono and `muted-foreground` (`▲ +124,30 € vs nov`), computed in integer cents, compared only inside one currency and drawn only where a real previous period exists and moved.
  - Added `features/balances/partial.ts`, the pure rules behind it, with a `node --test` suite.

### Changed

- **The cozar design system replaces the inherited one** (PR #16) — **Daniel Cózar** (`@dcozargrafia`):
  - Took the palette, both themes, the type scale, spacing, radius and motion from `@cozardev/tokens`; `styles.css` keeps only the money colours, the Tailwind mapping of the tokens, the utilities and the base layer.
  - IBM Plex Sans and IBM Plex Mono replace Geist Sans and Geist Mono, and `signal` becomes the brand slate instead of the inherited lilac.
  - Pinned `@babel/core` 7.29.7 for `@rolldown/plugin-babel`, so adding web dependencies cannot re-resolve its peer to Babel 8 and jump the React Compiler toolchain a major version.
- **Section LED and button cut** (`feat/cozar-traits`, PR #17, PR #18) — **Daniel Cózar** (`@dcozargrafia`):
  - Section headings open with a square `signal` LED and their `0X` index instead of the `//` marker.
  - Every button but `link` has its bottom-right corner cut at 45° through `corner-shape: bevel`, sized per button size by `--cut-sm`, `--cut-md` and `--cut-lg`; a browser without `corner-shape` keeps the square corner.
- **The product is called CZFinance** (PR #19) — **Daniel Cózar** (`@dcozargrafia`):
  - The app name, the landing copy, the meta and OG text, the push notification fallback title and the MCP `serverInfo.name` now say CZFinance.
  - On a phone the landing top bar shows the monogram alone, and `LogoMark` then carries the product name for screen readers.
- **CZFinance is its own product, not a fork kept level with upstream** (PR #21) — **Daniel Cózar** (`@dcozargrafia`):
  - The README and the landing link to this repository, and `LICENSE` adds the fork's copyright line next to Diego Quintana's, which the MIT text requires.
  - `docs/fork.md` states the standing: upstream is a read-only reference for defect and security fixes, never a target to stay level with.
  - Recorded the divergences this work adds there: D6 for bank sync (PR #15), D7 widened to the design traits (PR #17) and the new D8 for the CZFinance name and brand.

### Removed

- **The landing's open-source and self-host section** (PR #19) — **Daniel Cózar** (`@dcozargrafia`):
  - Removed the `OpenSource` block, its copy in both catalogs and the "Deploy to Cloudflare" pitch.
- **The one-click deploy button and the instructions for running this somewhere else** (PR #21) — **Daniel Cózar** (`@dcozargrafia`):
  - The README documents deploying this instance only; self-hosting instructions live in upstream's README.

### Fixed

- **Brand assets** (PR #19, PR #20) — **Daniel Cózar** (`@dcozargrafia`):
  - The SVG files use the brand kit's prefixed classes, so the copies served from `public/` keep their colours instead of falling back to the unstyled defaults.
  - The lockup is measured by its height, the kit's minimum being 16 px, instead of by its width.
  - `scripts/og.html` fails loudly when `/logo.svg` does not load, and its footer names the czfinance repository.
- **Period partials** (PR #18) — **Daniel Cózar** (`@dcozargrafia`):
  - A partial is drawn only when both period queries settled with their own data, so a placeholder or an error from the previous key no longer draws a delta.
  - The compared month is named by its short month even on the current period.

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
