# CZFinance — architecture

## Workspaces

- `apps/api`: REST API, OAuth 2.1 authorization server, and the MCP server at `/mcp` (Hono, D1 + Drizzle). A library, not a Worker of its own. MCP wiring: [mcp.md](./mcp.md).
- `apps/web`: the web app, plus the OAuth sign-in and consent pages (TanStack Start). It is the one Cloudflare Worker: `src/server.ts` hands `/api/*`, `/.well-known/*` and `/mcp` to `apps/api` and the rest to TanStack Start, so both share one origin and the session cookie is first-party.

The Worker's `wrangler.jsonc` sits at the repo root, where the Deploy to Cloudflare button reads it; the Vite plugin points at it with `configPath`. Run `wrangler` from `apps/web` with an explicit `-c`: Wrangler ignores the build's redirected config when the user config lives in another directory.
- `packages/i18n`: the one message catalog both apps use (Paraglide).

## Vertical slices

Folders are named after the business (`transactions/`, `balances/`), never after framework roles (`controllers/`, `services/`). A feature folder owns everything about its feature; only its registration lines live in the composition roots ([Adding a feature](../CODING_STANDARDS.md#adding-a-feature)).

Folders whose name says what they own are not listed below.

### API (`apps/api/src/features/`)

- `admin/`: instance-level registration mode (`open` | `invite_only` | `closed`), demo toggle (`demoEnabled`), and SHA-256-hashed invite links (`/api/admin/settings`, `/api/admin/invites`). `invite-rules.ts` (pure) derives invite lifecycle status and hashes tokens; `auth-access.ts` wires D1 access hooks into `createAuth` at `index.ts` so `auth/` stays independent.
- `onboarding/`: the wizard's single write (settings, currencies, categories, cash wallet).
- `demo/`: the demo ledger a guest finds when it signs in. `demo-ledger.ts` (pure) is the plan — the months, the movements and the transfers; `seed-demo.ts` writes it in one batch; `move-guest-data.ts` moves a guest's ledger to the account it becomes when it signs up.
- `accounts/`: banks, bank accounts, products, cash wallets, and cards. `source.ts` is the one place for where money is: ownership checks, currency, and the three-nullable-FK shape. `product-yield.ts` (pure) estimates what a product's balance earns from its annual rate.
- `transfers/`: also fees, the in-transit state, FX settlement, and turning a movement into a transfer: `convert-to-transfer.ts` deletes the movements and writes one transfer in a single batch (design D3), keeping their exact rows on `converted_from` so `undo-transfer-conversion.ts` puts them back.
- `documents/`: files attached to a source (contract, terms, fee table) in R2. `document-rules.ts` (pure) holds the accepted types and the size limit; upload and download stay in the web app, since agents cannot carry binary.
- `transactions/`: the movements, their source and their date. `installments.ts` (pure) holds how an expense the user spread over several months is seen in parts; `search-terms.ts` (pure) holds which words of a search carry meaning.
- `balances/`: `compute-balances.ts` (pure) is the one place for every balance, debt, cost basis, in-transit rule, and the as-of-date history. Also owns the list tools (`list_accounts`, `get_balance_history`).
- `calendar/`: per day of the user's timezone, what moved and which recurring expenses fall due. `calendar-days.ts` (pure) does the day grouping and the projection.
- `card-statements/`: what each credit card's statement asks for after a cut (design D16). `statement-dates.ts` (pure) holds the last cut, the payment day after it and what is left to pay; `list-card-cycles.ts` reads where each card stands, for `spending/`.
- `spending/`: how much the user may spend today, and what the balance looks like day by day. `safe-to-spend.ts` and `spending-period.ts` (pure) hold the rule and the days left in the month; `income-period.ts` (pure) holds the payday the period ends on; `forecast.ts` (pure) holds the running balance of the projection.
- `budgets/`: what each category may spend in a month, and what it already spent. `budget-progress.ts` (pure) holds what is left of a limit and how close it is.
- `savings-goals/`: what the user is saving for and what they put into it. `goal-progress.ts` (pure) holds how much of a goal is saved and what it asks for every month.
- `expected-incomes/`: the money the user expects, with how often it arrives. `next-income-date.ts` (pure) holds the next payday, counted from the anchor so the day of the month never drifts.
- `webhooks/`: the places the user asked the app to call when a bill falls due. `webhook-signature.ts` (pure) holds the HMAC of the call time and the body; the endpoint goes through `shared/public-url.ts`, the same check the push endpoints use.
- `bank-sync/`: the user's own Enable Banking application and the bank consents it carries (`/api/bank-sync`). The credentials are sealed with the instance secret `shared/aes-gcm.ts` provides (`user_id` is the additional authenticated data, and no route returns the key). `private-key.ts` (pure) accepts only a PKCS#8 RSA key usable for RS256; `bank-credentials-guest-rule.ts` (pure) keeps a guest from storing one. `enable-banking-client.ts` signs a one-hour RS256 JWT with WebCrypto for every call and turns a provider failure into `bank_provider_error` (502), logging only the status and the provider's error name. A connection starts at `GET /aspsps`, `POST /connections` stores a single-use `state` (15 minutes) and the browser returns through `GET /callback`, which creates the session and writes one `bank_account_link` per account, identified by `identification_hash` so a reconnect keeps the product mapping; `PATCH /links/:id` maps an account to a product of its currency and fetches its first 90 days in that request, with the user present; a fetch that fails never undoes the mapping, the response says it did not finish. `DELETE /connections/:id` revokes the session at the bank, best effort, and answers whether the consent is gone there too. `DELETE /credentials` removes everything the key carried: every stored session is revoked at the bank best effort, then the connections go and their links and staged movements cascade with them; booked movements stay, because they are the user's ledger. The answer says whether every consent was revoked and, when one was not, until when it is still live at the bank. `sync-bank-accounts.ts` fetches the accounts mapped on the newest live consent of their bank — a reconnect whose revoke failed leaves an older consent active, and only the newest is read — following the provider's `continuation_key` up to a page cap and keeping `BOOK` movements only. `bank-movement.ts` (pure) is the mapping: `CRDT`/`DBIT` to income/expense, the decimal amount to positive cents, `entry_reference` else `transaction_id` as the id, remittance lines as the title. A movement with no id, another currency or no readable amount is counted in the log and never stored. `sync-link.ts` writes those rows in two statements with one JSON bind each (D1 allows 100 bound parameters), so a 90-day fetch costs what a daily one costs, and the unique key `(user_id, link_id, external_id)` makes a re-fetch a no-op and never resurrects a row the user dismissed. `GET /inbox` lists the pending rows of each account with the duplicate verdict the statement import's own dry run gives (no movement is written), and the transfers it suggests to book as one; `suggest-pairs.ts` (pure) holds that rule — opposite types, the same amount in cents and the same currency, two different accounts, booked within a day of each other — and a row is never paired silently. `POST /inbox/accept` books the chosen rows through `importTransactions` with the link's product and the bank movement id, then marks each row accepted with the movement it became, so accepting twice books nothing; a row already recorded, on an unmapped account, or on a product that took another currency is skipped with its reason and stays pending. `POST /inbox/dismiss` leaves a row out for good. `POST /inbox/accept-pair` books one transfer through the transfers feature's `transferRows`, never an income and an expense (D3), in the same batch that marks both rows accepted; its `manual` flag drops only the suggestion's one-day window, for a pair the suggestion did not find. `POST /inbox/accept-transfer` does the same for ONE row whose other leg is not in the inbox: the user names the other side, the row's type decides the direction, and a card is never an origin, and `bank_sync_row.transfer_id` records the transfer it became, so a leg arriving later can be absorbed into it. `POST /inbox/accept-into-transfer` absorbs that late leg (S3): the inbox offers it per row as `absorbedInto`, and the route marks the row accepted with the same `transfer_id`, writing nothing to the ledger; the rule is re-checked inside the statement. `POST /inbox/transfer/:id/undo` undoes a transfer that came from the inbox (S5): its rows return to `pending` in the batch that deletes it, because `transfer_id` is ON DELETE SET NULL and deleting alone would leave them accepted and unlinked, so the money would vanish from both the ledger and the inbox. Both routes refuse a row the inbox reads as recorded (`duplicate`), asked of the statement import's own dry run, so a movement is never left in the ledger while a transfer counts the same money. `remind-expiring-consents.ts` is the expiry reminder (S9): a consent inside its last seven days is announced once with the `bank_consent_expiring` push kind, and `reminded_for` holds the `valid_until` already announced, so one expiry is never announced twice while a reconnect's new consent is announced again.
- `mcp/`: the MCP server; collects every feature's tools and guards `/mcp`. `guest-rule.ts` (pure) keeps a guest away from the tools.

Build on `source.ts` and `compute-balances.ts` instead of re-deriving their rules.

### Web (`apps/web/src/features/`)

- `auth/`: also the OAuth consent card, and the anonymous client that signs a guest in. `session-gate.ts` (pure) is the one redirect decision for both `/_app` and `/onboarding`, and `settings/session-guard.ts` is its `beforeLoad` wiring (in `settings/` because it reads the settings query, and `auth/` imports no feature): the gates run before a page renders, so the shell only composes layout.
- `admin/`: the super-admin console at `/admin` (registration mode, demo toggle, invites, and users).
- `landing/`: the signed-out home at `/`, the only feature that imports `demo/`.
- `legal/`: the public privacy and terms pages (`/privacy`, `/terms`), a signed-out leaf that imports no other feature.
- `demo/`: the "Try the demo" button, the seed call, and `use-guest-seed.ts`, the shell hook that gives a guest its demo ledger.
- `onboarding/`: the first-run wizard.
- `settings/`: also manages categories; `categories/` holds the query hooks and the category mark (`category-mark.tsx`) that settings, budgets and the movement dialog render. Also the webhooks block: the hooks the app calls when a bill falls due, and the days before it the app warns; `use-due-bill-announcement.ts` is the shell hook that fires the check once per open. The bank sync section uploads the user's own Enable Banking application key.
- `accounts/`: also the adjust-balance dialog and the source picker other forms reuse.
- `balances/`: the overview and the source detail page (`/accounts/$type/$id`).
- `documents/`: the file section on the source detail page, which `balances/source-page.tsx` renders. No page of its own, and it imports only the `SourceRef` type from `accounts/`.
- `counterparties/`: the contacts list and the contact detail page (`/contacts/$id`).
- `card-statements/`: the dialog that records a card's statement and its mutation hook; the safe-to-spend card opens it.
- `spending/`: the card on the overview that says how much the user may spend today, and the forecast of the balance day by day.
- `savings-goals/`: the savings goals page (`/savings`) and its query hooks.
- `expected-incomes/`: the expected-income form, row and query hooks used by Recurrentes (`/recurring`).
- `budgets/`: the budgets page (`/budgets`) and its query hooks.
- `bank-sync/`: the review inbox at `/inbox` (S12): the pending movements grouped by account, the transfer suggestions, and the accept, dismiss and pair mutations. `shared/navigation.ts` carries the destination, and the shell passes it the pending count the inbox answers with, so neither `shared/` nor the feature imports the other.

`shared/api.ts` is the single Hono RPC client, with `unwrap()`.

Every query key starts with a root from `shared/query-keys.ts`. A mutation refreshes data only through `invalidateFor(queryClient, change)` in `shared/invalidation.ts`, whose graph says which roots each kind of write makes stale; `invalidation.test.ts` fails when a root is left out of it.

## Dependency order

A feature imports only from features earlier in this order:

```
admin → categories → settings → accounts → onboarding → documents → counterparties → expected-incomes
           → transactions → recurring-expenses → recurring-transfers → balances → balance-adjustments → transfers → calendar
           → card-statements → savings-goals → spending → webhooks → budgets → bank-sync → demo → landing → legal → scheduled → mcp
```

`auth/` is a foundation in both apps (the API's `email/` and `push/` too), outside the order: any feature may import them. `mcp/` is a leaf adapter at the end of the API order — no other feature may import from `features/mcp/` (`McpContext` lives in `shared/mcp-context.ts`). `settings/` sits at the front because most features read it; importing it is still following the order. `landing/` is the web's signed-out leaf: it composes `auth/` and `demo/`, and no feature imports it.

The API's `demo/` writes the rows of every feature's tables, so it sits near the end; the composition root (`index.ts`) wires its guest handoff, which keeps `auth/` from importing a feature.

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
- **The web `balances/` and `spending/` slices reference each other.** The overview (`balances/`) opens with the safe-to-spend card, so `balances → spending`. The card only reads the spending API, and nothing in `spending/` reads the balances slice, so the edge does not close.
- **The web `balances/` names how many bank movements wait for review.** The overview (`balances/`) shows the review count with a link to `/inbox`, so `balances → bank-sync`. Nothing in `bank-sync/` reads the balances slice.

Anything two features need that is not a domain noun moves to `shared/`, and `shared/` imports nothing from `features/`.

## Scheduled work

One daily cron trigger (`triggers` in `wrangler.jsonc`, 13:17 UTC) calls the Worker's `scheduled` handler, which runs `runScheduled` (`features/scheduled/run-scheduled.ts`). It deletes the abandoned guests (created more than seven days ago, with no live session) and every row they own, in one batch of one statement per table, ordered children first: a `restrict` foreign key stops the cascade from the user row alone, and a statement per guest would hit D1's per-invocation query limit. Their uploaded documents stay in R2. Then it checks the bills of each user who set a reminder and has an active webhook, so a reminder no longer waits for the user to open the app. The web shell still calls `POST /api/webhooks/check` on load; both run the same check, which announces a bill once per due date. Then it reminds the users whose bank consent ends inside its last week, so they reconnect before it dies, and finally it syncs bank movements (S9); each user in every step runs in its own try/catch, so one unreachable bank or one dead push endpoint costs nobody else their day. The 50 queries of an invocation are planned in full: guest cleanup spends one statement per owned table plus the user rows, each job reads its cohort with one query, a due check costs up to four queries, a bank sync three (the account read, one insert for every movement it found, one update for every window it moves), and an expiry reminder two (the subscription read and the `reminded_for` write), three when a stored endpoint answered gone. What is left is shared, two thirds to the bill reminders, and of the rest the sync takes what remains after the reminder keeps one slot; `REMINDER_BATCH_SIZE` shrinks as `guestOwnedTables` grows. All three cohorts rotate daily and each takes only the users whose turn it is. Without `BANK_CREDENTIALS_KEY` the sync does not run at all (S2), and without the VAPID keys no reminder leaves the Worker, so a user who never configured a bank sees no behavior change (S1).

## Turborepo

- Keep `"ui": "stream"` in `turbo.json`: under the TUI on Windows (ConPTY), `wrangler dev` starts but its worker answers no request.
- Keep task caching as configured: `packages/i18n` generates `src/paraglide/` during `build`, and `check-types`, `dev`, and `test` depend on `^build` so it exists first.
