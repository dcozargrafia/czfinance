# CZFinance — feature map

Folder and layering rules: [architecture.md](./architecture.md#vertical-slices).

Folders whose name says what they own are not listed below.

## API (`apps/api/src/features/`)

- `admin/`: instance-level registration mode (`open` | `invite_only` | `closed`), demo toggle (`demoEnabled`), and SHA-256-hashed invite links (`/api/admin/settings`, `/api/admin/invites`). `invite-rules.ts` (pure) derives invite lifecycle status and hashes tokens; `auth-access.ts` wires D1 access hooks into `createAuth` at `index.ts` so `auth/` stays independent.
- `onboarding/`: the wizard's single write (settings, currencies, categories, cash wallet).
- `demo/`: the demo ledger a guest finds when it signs in. `demo-ledger.ts` (pure) is the plan — the months, the movements and the transfers; `seed-demo.ts` writes it in one batch; `move-guest-data.ts` moves a guest's ledger to the account it becomes when it signs up.
- `accounts/`: banks, bank accounts, products, cash wallets, and cards. `source.ts` is the one place for where money is: ownership checks, currency, and the three-nullable-FK shape. `product-yield.ts` (pure) estimates what a product's balance earns from its annual rate.
- `transfers/`: also fees, the in-transit state, FX settlement, and turning a movement into a transfer: `convert-to-transfer.ts` deletes the movements and writes one transfer in a single batch (design D3), keeping their exact rows on `converted_from` so `undo-transfer-conversion.ts` puts them back.
- `documents/`: files attached to a source (contract, terms, fee table) in R2. `document-rules.ts` (pure) holds the accepted types and the size limit; upload and download stay in the web app, since agents cannot carry binary.
- `transactions/`: the movements, their source and their date. `GET /api/transactions` answers one array with at most 200 rows, for the views that show a fixed number; `GET /api/transactions/page` answers `{ items, nextCursor }`, for the ones that must reach every row. `transfers/` has the same pair.
  - An `excluded` movement still moves its balance, but every income or expense report leaves it out (D3). Each report filters it itself, because the shared list filter must still return it.
  - `suggest-key.ts` (pure) is the one rule categories and titles learn with: normalize the counterparty name (else the concept without digits), and the most used wins, the most recent on a tie. `suggest-category.ts` applies it to categories, and `suggest-title.ts` to the titles the user gave renamed movements (#131): only a rename teaches. `statementText` gives the text every such rule reads, the statement's whatever the title became, so a rename moves no duplicate, subscription or suggestion.
  - `duplicate.ts` (pure) decides when an imported row is already recorded; `installments.ts` (pure) splits an expense spread over months.
- `balances/`: `compute-balances.ts` (pure) is the one place for every balance, debt, cost basis, in-transit rule, and the as-of-date history; `openings.ts` (pure) works the past back from an opening balance. Also owns the list tools (`list_accounts`, `get_balance_history`).
- `calendar/`: per day of the user's timezone, what moved and which recurring expenses fall due. `calendar-days.ts` (pure) does the day grouping and the projection.
- `card-statements/`: what each credit card's statement asks for after a cut (design D16). `statement-dates.ts` (pure) holds the last cut, the payment day after it and what is left to pay; `list-card-cycles.ts` reads where each card stands, for the forecast in `spending/` and, through `get-card-cycles.ts`, for the card's page and the `list_card_cycles` tool.
- `spending/`: the day-by-day balance forecast (`forecast.ts`), and a month's spending by category against the month before (`category-spending.ts`), and the current month against the average of up to 12 complete ones (`spending-history.ts`). The three rules are pure, and so is `normal-week.ts`, the forecast's daily pace. `monthly-summary.ts` (pure) says when the monthly summary push is due and what it highlights; `send-monthly-summary.ts` picks its cohort and sends it for the daily run.
- `budgets/`: what each category may spend in a month and what it already spent. `budget-spending.ts` is that spent amount for both the list and the alerts: expenses plus each installment's share of the month, never an excluded movement (D15). `budget-alerts.ts` announces the 80% and 100% thresholds once per budget and month.
- `savings-goals/`: what the user is saving for and what they put into it. `goal-progress.ts` (pure) holds how much of a goal is saved and what it asks for every month.
- `expected-incomes/`: the money the user expects, with how often it arrives. `next-income-date.ts` (pure) holds the next payday, counted from the anchor so the day of the month never drifts.
- `webhooks/`: the places the user asked the app to call when a bill falls due. `webhook-signature.ts` (pure) holds the HMAC of the call time and the body; the endpoint goes through `shared/public-url.ts`, the same check the push endpoints use.
- `bank-sync/`: the user's own Enable Banking application, the bank consents it carries, and the review inbox (`/api/bank-sync`).
  - **Credentials** are sealed with the instance secret (`shared/aes-gcm.ts`, `user_id` as additional data), and no route returns the key. Deleting them revokes every consent at the bank, best effort, and keeps the booked movements: they are the user's ledger.
  - **Connecting:** `start-connection.ts` → the bank → `bank-callback.ts`, which writes one link per account, keyed by `identification_hash` so a reconnect keeps the product mapping. Mapping an account to a product fetches its first 90 days.
  - **Syncing:** `sync-bank-accounts.ts` reads only the newest live consent of each bank, and `bank-movement.ts` (pure) maps a provider movement to a row. `sync-link.ts` writes with one JSON bind per statement (D1 allows 100 parameters), and its unique key makes a re-fetch a no-op that never brings back a dismissed row.
  - **The inbox:** `get-inbox.ts` lists the pending rows with the import's duplicate verdict, a suggested category (`suggest-category.ts`), a suggested title, and the transfers it could form (`suggest-pairs.ts`). Accepting takes a title per row; the bank's text stays as the movement's statement text. Accepting books through `importTransactions`; a pair or a single leg books as one transfer, never as an income plus an expense (D3). A row the inbox reads as a duplicate is skipped, never booked twice or turned into a transfer.
  - **Undoing** a transfer from the inbox puts its rows back to pending in the same batch (`undo-inbox-transfer.ts`): the foreign key is `ON DELETE SET NULL`, so deleting alone would make the money vanish from both the ledger and the inbox.
  - **Deleting** an accepted movement puts its row back to pending too (#207, `transactions/delete-transaction.ts`), also when it paid a recurring expense. Dismissing it there is how a charge stays out for good. With the bank removed there is no row to go back to.
  - `remind-expiring-consents.ts` pushes once per expiry when a consent enters its last seven days.
- `mcp/`: the MCP server; collects every feature's tools and guards `/mcp`. `guest-rule.ts` (pure) keeps a guest away from the tools.

Build on `source.ts` and `compute-balances.ts` instead of re-deriving their rules.

## Web (`apps/web/src/features/`)

- `auth/`: also the OAuth consent card, and the anonymous client that signs a guest in. `session-gate.ts` (pure) is the one redirect decision for both `/_app` and `/onboarding`, and `settings/session-guard.ts` is its `beforeLoad` wiring (in `settings/` because it reads the settings query, and `auth/` imports no feature): the gates run before a page renders, so the shell only composes layout. The app gate empties the query cache whenever the session belongs to another user than the cached data (#125).
- `admin/`: the super-admin console at `/admin` (registration mode, demo toggle, invites, and users).
- `landing/`: the signed-out home at `/`, the only feature that imports `demo/`.
- `legal/`: the public privacy and terms pages (`/privacy`, `/terms`), a signed-out leaf that imports no other feature.
- `demo/`: the "Try the demo" button, the seed call, and `use-guest-seed.ts`, the shell hook that gives a guest its demo ledger.
- `onboarding/`: the first-run wizard.
- `settings/`: also manages categories; `categories/` holds the query hooks and the category mark (`category-mark.tsx`) that settings, budgets and the movement dialog render. Also the webhooks block: the hooks the app calls when a bill falls due, and the days before it the app warns; `use-due-bill-announcement.ts` is the shell hook that fires the check once per open. The bank sync section uploads the user's own Enable Banking application key. `sign-out.ts` (`useSignOut`) is the one way out, in `settings/` because it also drops this browser's push subscription (#126) and `auth/` imports no feature: it ends the session and empties the query cache.
- `accounts/`: the pages and dialogs that create and edit banks, accounts and cards, the adjust-balance dialog, and the source picker other forms reuse. Two of its screens live elsewhere, because this folder comes before the ones they read: `/accounts` in `balances/` and `/accounts/new-pocket` in `transfers/`. The balance queries (`balances-api.ts`) are here, not in `balances/`, because the source picker shows each balance.
- `balances/`: the screens that show balances: the overview (which categories need a look is the pure `to-watch.ts`), the accounts page (`/accounts`, `accounts-page.tsx`), the source detail page (`/accounts/$type/$id`), and the balance history chart the last two render.
- `transfers/`: also the new pocket page (`/accounts/new-pocket`, `new-pocket-page.tsx`), because the money set aside is recorded as a transfer from the parent product.
- `documents/`: the file section on the source detail page, which `balances/source-page.tsx` renders. No page of its own, and it imports only the `SourceRef` type from `accounts/`.
- `card-statements/`: the statement section of a credit card's page (its cycle, what the last statement still asks for), the dialog that records or corrects the statement, and their query hooks. `balances/source-page.tsx` renders it.
- `spending/`: the forecast of the balance day by day that `/calendar` shows under the chosen day, and the spending page (`/spending`): the history query, its bar chart and its table (the average comes from the API's pure `spending-history.ts`). The by-category query of one month serves the overview's spent figure, and the history its average and To watch.
- `savings-goals/`: the savings goals page (`/savings`) and its query hooks.
- `expected-incomes/`: the expected-income form, row and query hooks used by Recurrentes (`/recurring`).
- `budgets/`: the budgets page (`/budgets`) and its query hooks.
- `bank-sync/`: the review inbox at `/inbox`: pending movements by account, with a title field (`transactions/title-pick.tsx`, which the import preview shares), category pickers that show the learned suggestion, bulk assign for the ticked rows, and the transfer suggestions. The choices live on screen only, so a reload brings the suggestions back. The shell gets the pending count through `shared/navigation.ts`, so neither imports the other.
