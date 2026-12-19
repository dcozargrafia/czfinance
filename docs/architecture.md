# CZFinance — architecture

## Workspaces

- `apps/api`: REST API, OAuth 2.1 authorization server, and the MCP server at `/mcp` (Hono, D1 + Drizzle). A library, not a Worker of its own. MCP wiring: [mcp.md](./mcp.md).
- `apps/web`: the web app, plus the OAuth sign-in and consent pages (TanStack Start). It is the one Cloudflare Worker: `src/server.ts` hands `/api/*`, `/.well-known/*` and `/mcp` to `apps/api` and the rest to TanStack Start, so both share one origin and the session cookie is first-party.

The Worker's `wrangler.jsonc` sits at the repo root, where the Deploy to Cloudflare button reads it; the Vite plugin points at it with `configPath`. Run `wrangler` from `apps/web` with an explicit `-c`: Wrangler ignores the build's redirected config when the user config lives in another directory.

`wrangler dev` cannot run this Worker: TanStack Start resolves its `#tanstack-*` entry specifiers through Vite only, and one of them is a virtual module, so esbuild stops with `Could not resolve "#tanstack-router-entry"`. Develop with `pnpm dev` (Vite with the Cloudflare plugin, in `workerd`, with HMR), and do not add esbuild aliases for those specifiers. Production bundles with `vite build` into `dist/server/`, whose generated `wrangler.json` is `no_bundle: true`; `wrangler dev -c dist/server/wrangler.json` reproduces a production build against its own empty D1.
- `packages/i18n`: the one message catalog both apps use (Paraglide).

## Vertical slices

Folders are named after the business (`transactions/`, `balances/`), never after framework roles (`controllers/`, `services/`). A feature folder owns everything about its feature; only its registration lines live in the composition roots ([Adding a feature](../CODING_STANDARDS.md#adding-a-feature)).

What each feature folder owns: [features.md](./features.md).

`shared/api.ts` is the single Hono RPC client, with `unwrap()`.

Every query key starts with a root from `shared/query-keys.ts`. A mutation refreshes data only through `invalidateFor(queryClient, change)` in `shared/invalidation.ts`, whose graph says which roots each kind of write makes stale; `invalidation.test.ts` fails when a root is left out of it.

## Dependency order

A feature imports only from features earlier in this order:

```
admin → categories → settings → accounts → onboarding → documents → counterparties → expected-incomes
           → transactions → recurring-expenses → recurring-transfers → balances → balance-adjustments → transfers → calendar
           → card-statements → savings-goals → spending → webhooks → budgets → bank-sync → demo → user-data → landing → legal → scheduled → mcp
```

`auth/` is a foundation in both apps (the API's `email/` and `push/` too), outside the order: any feature may import them. `mcp/` is a leaf adapter at the end of the API order — no other feature may import from `features/mcp/` (`McpContext` lives in `shared/mcp-context.ts`). `settings/` sits at the front because most features read it; importing it is still following the order. `landing/` is the web's signed-out leaf: it composes `auth/` and `demo/`, and no feature imports it.

The API's `demo/` writes the rows of every feature's tables, so it sits near the end; the composition root (`index.ts`) wires its guest handoff, which keeps `auth/` from importing a feature. The API's `user-data/` (export and account deletion) reads and deletes the rows of every feature's tables too, so it follows `demo/`, and the cron's guest cleanup shares its `deleteOwnedRows`.

The API's dependency order and explicit cross-order exceptions are enforced in CI by `apps/api/src/test/feature-boundaries.test.ts`:

- **Table definitions point both ways.** A `*.schema.ts` declares foreign keys into another feature's tables, and the queries that read those tables import them the same way: `transactions/transaction.schema.ts` references `recurring-expenses`, `recurring-transfers` and `transfers`, and `balances/get-balances.ts` reads the `transfer` and `balance_adjustment` tables. Read these as data references; the order governs each feature's logic.
- **The API's `accounts/update-product.ts` checks currency-lock references.** Changing a product's currency is refused when movements exist on it, so `update-product.ts` reads `transaction`, `transfer`, and `balance_adjustment` schemas.
- **The API's `categories/` reads tables that reference a category.** `delete-category` and `merge-categories` check or reassign rows in `transaction`, `recurring_expense`, and `budget` schemas.
- **The API's `counterparties/` aggregates movements per contact.** `list-counterparties` and `get-counterparty` read `transactions/transaction.schema` and `transactions/card-currency` to compute contact totals.
- **The API's `transfers/` reads `bank_sync_row` as a data reference.** A transfer cannot tell whether an inbox row booked it, so `list-transfers.ts` reads it to expose which Undo it needs, and `delete-transfer.ts` to refuse a delete that would orphan those rows (undoing is the way out). Writing them stays bank-sync's alone.
- **The API's `recurring-transfers/` books due dates through `transfers/`.** `confirm-recurring-transfer.ts` calls `transferRows` and stamps `recurring_transfer_id`.
- **The web `accounts/` and `balances/` slices reference each other.** `balances/` renders the account rows and the source detail page, and `accounts/sources.ts` reads balances through `balances-api`. Unwinding it means moving the source list and the balance query into `shared/`.
- **The web `balances/`, `transfers/` and `accounts/` slices reference each other.** `balances/source-page.tsx` opens `transfers/new-transfer-dialog`, which pulls `accounts/sources`, and `accounts/new-pocket-page.tsx` creates a transfer through `transfers/transfers-api` to move money into a pocket, so `balances → transfers → accounts → balances` is a cycle the order cannot express. It is safe because no module runs anything at import time. Nothing else may add edges across the order.
- **The web `counterparties/` and `transactions/` slices reference each other.** `counterparties/contact-page.tsx` renders the shared movement row and reads the contact list, and `transactions/new-transaction-dialog.tsx` reads the contact list to offer it, so `transactions → counterparties → transactions` is a cycle the order cannot express. It is safe because no module runs anything at import time. Unwinding it means moving `TransactionRow` into `shared/`.
- **The web `balances/` reads `spending/` for the overview's Gastos block.** The overview (`balances/overview-spending.tsx`) renders the month's top categories with `useCategorySpending` and the share text from `spending-change`, so `balances → spending` is one way: nothing in `spending/` reads the balances slice.
- **The web `balances/` reads `budgets/` for the same block's category limits.** `balances/overview-spending.tsx` takes only each budget's limit through `useBudgets`; the amounts come from `spending/`. Nothing in `budgets/` reads the balances slice.
- **The web `calendar/` slice reads `spending/` one way.** The calendar screen presents the month forecast, so `calendar → spending`. The forecast only reads the spending API, and nothing in `spending/` reads the calendar slice.
- **The web `balances/` names how many bank movements wait for review.** The overview (`balances/`) shows the review count with a link to `/inbox`, so `balances → bank-sync`. Nothing in `bank-sync/` reads the balances slice.

Anything two features need that is not a domain noun moves to `shared/`, and `shared/` imports nothing from `features/`.

## Scheduled work

One daily cron trigger (`triggers` in `wrangler.jsonc`, 13:17 UTC) calls the Worker's `scheduled` handler, which runs `runScheduled` (`features/scheduled/run-scheduled.ts`). It deletes the abandoned guests (created more than seven days ago, with no live session) and every row they own, in one batch of one statement per table, ordered children first: a `restrict` foreign key stops the cascade from the user row alone, and a statement per guest would hit D1's per-invocation query limit. Their uploaded documents stay in R2. Then it checks the bills of each user who set a reminder and is reachable: an active webhook, or, only when the VAPID push config is present, a `push_subscription`. The cohort query selects the user's `timezone`, `reminderLeadDays` and `locale` in the same statement, and passes them with the push config into `checkDueBills`. The web shell still calls `POST /api/webhooks/check` on load; both run the same check, which announces a due date once per channel: the webhook stamp `notified_on` is written only when every active hook received the call, while the push stamp `push_notified_on` is written when the user had at least one device, whatever the send outcome (with no device nothing is stamped, so the push is still owed), sending at most one push per kind per user per run. The HTTP check stays webhook-only and never reads `push_subscription` or touches `push_notified_on`, so opening the app never silences the cron's push. Then it reminds the users whose bank consent ends inside its last week, so they reconnect before it dies, and finally it syncs bank movements (S9); each user in every step runs in its own try/catch, so one unreachable bank or one dead push endpoint costs nobody else their day. The 50 queries of an invocation are planned in full, counting a `db.batch()` call as one query, as D1's per-invocation limit does however many statements it carries ([limits](https://developers.cloudflare.com/d1/platform/limits/)): guest cleanup is one batch, each job reads its cohort with one query, a due check costs up to four queries (the single due scan, one `db.batch()` reading the hooks and push subscriptions, the dead-device delete in `deliverPush`, and one `db.batch()` writing both tables' `notified_on` and `push_notified_on` stamps), a bank sync three (the account read, one insert for every movement it found, one update for every window it moves), and an expiry reminder two (the subscription read and the `reminded_for` write), three when any stored endpoint answered gone, since `deliverPush` deletes them all in one statement. What is left is shared, two thirds to the bill reminders, and of the rest the sync takes what remains after the reminder keeps one slot; a new entry in `guestOwnedTables` costs the cohorts nothing (today: 7 bill reminders, 2 expiry reminders, 4 bank syncs per run). The budget counts D1 queries only: the external fetches (bank pages, webhooks, pushes) fall under the Workers subrequest limit, a separate cap tracked in issue #76 (https://github.com/dcozargrafia/czfinance/issues/76). All three cohorts rotate daily and each takes only the users whose turn it is. Without `BANK_CREDENTIALS_KEY` the sync does not run at all (S2), and without the VAPID keys no push leaves the Worker (the due cohort falls back to active webhooks only), so a user who never configured a bank sees no behavior change (S1).

## Turborepo

- Keep `"ui": "stream"` in `turbo.json`: under the TUI on Windows (ConPTY), `wrangler dev` starts but its worker answers no request.
- Keep task caching as configured: `packages/i18n` generates `src/paraglide/` during `build`, and `check-types`, `dev`, and `test` depend on `^build` so it exists first.
