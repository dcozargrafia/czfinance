# CZFinance — architecture

## Stack

The code: one pnpm monorepo, built with Turborepo, that compiles into one Worker.

```mermaid
flowchart LR
  subgraph i18n["packages/i18n"]
    P["Paraglide catalogs<br/>en.json · es.json"]
  end
  subgraph api["apps/api (a library)"]
    H["Hono app<br/>index.ts"] --> R["REST routes<br/>/api/*"]
    H --> BA["Better Auth<br/>OAuth 2.1 server"]
    H --> M["MCP server<br/>/mcp (TanStack AI)"]
    R --> UC["use cases<br/>features/*"]
    M --> UC
    UC --> DZ["Drizzle + zod"]
  end
  subgraph web["apps/web (the Worker)"]
    S["src/server.ts"] --> TS["TanStack Start<br/>Router · Query"]
    TS --> UI["React 19 · shell<br/>feature screens"]
  end
  S -->|"/api/* · /.well-known/* · /mcp"| H
  TS -->|"Hono RPC client"| R
  subgraph ui["packages/ui"]
    PU["shared components<br/>shadcn/ui · Tailwind mapping"]
  end
  P --> api
  P --> web
  PU --> web
```

What runs: one Cloudflare Worker serves the web app, the API and `/mcp` from one origin, so the session cookie is first-party.

```mermaid
flowchart TB
  B["Browser / installed PWA"] --> W
  A["AI agent<br/>MCP client with OAuth"] -->|/mcp| W
  GH["GitHub Actions<br/>on push to main"] -->|"D1 migrations, then wrangler deploy"| W
  subgraph CF["Cloudflare"]
    C["Cron 13:17 UTC"] -->|scheduled| W["Worker dqfinance"]
    W --> D1[("D1 dqfinance-db")]
    W --> R2[("R2 dqfinance-documents")]
    W --> EM["send_email binding"]
  end
  W -.->|"only when its secrets are set"| EXT
  subgraph EXT["External, optional"]
    EB["Enable Banking<br/>each user's own app"]
    PS["Web push services"]
    WH["User webhooks"]
    MAIL["Resend / SMTP"]
  end
```

## Workspaces

- `apps/api`: REST API, OAuth 2.1 authorization server, and the MCP server at `/mcp` (Hono, D1 + Drizzle). A library, not a Worker of its own. MCP wiring: [mcp.md](./mcp.md).
- `apps/web`: the web app, plus the OAuth sign-in and consent pages (TanStack Start). It is the one Cloudflare Worker: `src/server.ts` hands `/api/*`, `/.well-known/*` and `/mcp` to `apps/api` and the rest to TanStack Start, so both share one origin and the session cookie is first-party.
- `apps/catalogue`: a Storybook of the components in `packages/ui`, for development only. It is never deployed.
- `packages/i18n`: the one message catalog every app uses (Paraglide).
- `packages/ui`: the generic components and their `styles.css`, for any app of the workspace. It imports nothing from `apps/` or from `packages/i18n`.

`packages/ui` ships its TypeScript source, with no build step: the app that imports it compiles it, so Fast Refresh and React Compiler treat it like the app's own code. What follows from that:

- **One entry per component:** `@dqfinance/ui/button`, never a barrel. A new `src/<name>.tsx` is exported on its own; a `.ts` entry needs its own line in `exports`.
- **Inside the package, import with `#ui/<name>` and `#hooks/<name>`**, never `#/`: that alias is `apps/web`'s, and the app's bundler would resolve it to the app.
- **`@source` in its `styles.css` is required.** Tailwind scans only the app's folder, so without that line the classes used just by the package leave the CSS with no error.
- **Its words come from the app** through `UiStringsProvider`; `apps/web` fills it from the catalog in `shared/ui/app-ui-strings.tsx`, mounted in the root route. A component that needs one throws outside the provider, so a test that renders one passes `{ wrapper: AppUiStrings }`.
- **No `sideEffects` field in its `package.json`:** it made the client build split into 17 more chunks (+10 kB gzip).

What belongs in the package and what stays in the app: [components.md](./components.md#where-a-component-lives).

`apps/catalogue` is an app of its own because its stories need both `packages/ui` and the texts of `packages/i18n`, which `packages/ui` may not import.

- **Its scripts are `storybook` and `build-storybook`, never `dev` or `build`**, so `turbo run build` skips it, and the root `pnpm build` never names it. CI runs `pnpm catalogue:build` as a step of its own.
- **`storybook build` only bundles:** a story that throws when it paints still builds. `src/catalogue.test.ts` (part of `pnpm test`) renders every story in happy-dom, and fails when a component has none. happy-dom has no layout, so a broken style passes.
- **Its `vite.config.ts` has React Compiler, like the app's, and not the Cloudflare or TanStack Start plugins:** it runs without the Worker.
- **A dependency it shares with `apps/web` keeps the same range.** After installing one, read the lockfile diff: pnpm may move a package the app ships (adding Recharts here moved its `reselect`).

The Worker's `wrangler.jsonc` sits at the repo root, where the Deploy to Cloudflare button reads it; the Vite plugin points at it with `configPath`. Run `wrangler` from `apps/web` with an explicit `-c`: Wrangler ignores the build's redirected config when the user config lives in another directory.

`wrangler dev` cannot run this Worker: TanStack Start resolves its `#tanstack-*` entry specifiers through Vite only, and one of them is a virtual module, so esbuild stops with `Could not resolve "#tanstack-router-entry"`. Develop with `pnpm dev` (Vite with the Cloudflare plugin, in `workerd`, with HMR), and do not add esbuild aliases for those specifiers. Production bundles with `vite build` into `dist/server/`, whose generated `wrangler.json` is `no_bundle: true`; `wrangler dev -c dist/server/wrangler.json` reproduces a production build against its own empty D1.

Better Auth has two instances, both created per request and never at module scope: Better Auth starts D1 I/O when it is created, and a Worker hangs when a request awaits I/O that belongs to another request. Pass the request's origin: each hostname the Worker answers on is its own OAuth issuer, so a token from one does not work on another.

- **`c.var.sessionAuth`** (`createSessionAuth`) reads the session and does nothing else, in two D1 reads (`session`, `user`). Every REST route uses it through `requireSession` or `requireSuperAdmin`, and `/api/auth/get-session` is served by it.
- **`c.var.auth`** (`createAuth`) is the full one: sign-in, the administration of users and the OAuth server. It reads `oauth_resource` when it is created and `jwks` on each session read, so only `/api/auth/*`, `/.well-known/*` and `/mcp` create it. Their env is `AuthServerEnv`; under `AppEnv`, `c.var.auth` does not type-check.

What both must agree on (secret, origin, limits, password rules, the role and guest plugins) lives once, in `features/auth/auth-options.ts`. `features/auth/session-reads.test.ts` fails when a REST route reads `oauth_resource` or `jwks` again.

Only `/api/auth/get-session` renews a session: it lasts 30 days without use (`auth-options.ts`), and a read at least a day after the last renewal moves the row and sends a new cookie. Better Auth works out that last renewal as the expiry minus the length, so making sessions longer makes every open one due on its next read: it gets the new length then, and none is closed. The guards read it with `disableRefresh` (`readSession`), because their response does not carry that cookie, and a row renewed without it lets the browser's expire while the app is in use. The web asks for the session when it opens, on every navigation (`appGate`) and when it comes back to the foreground or online (`authClient.useSession`, mounted in the shell; do not turn off its `refetchOnWindowFocus`).

The session instance refuses an expired session and expires its cookies, but leaves its row. The OAuth provider revokes the agent tokens bound to a session in a hook on that delete, which only the full instance has; deleting the row without it clears their `session_id`, and an opaque access token stays valid until it expires. While the row is there, the provider sees the session expired and refuses them (`agent-tokens.test.ts`). The length of a session does not reach an agent: an access token lasts an hour, and the refresh token of `offline_access` has its own 30 days, counted from its last use. Only a new password ends that one too ([mcp.md](./mcp.md#a-new-password)).

### Passwords and sign-in limits

- **A new password** (sign-up, change, reset) has at least 12 characters and is not in Have I Been Pwned's list of leaked ones. One already in use keeps working whatever its length, so a field that asks for the current password carries no minimum. The length is in `auth/confirm-password.ts` for the API and in `auth/password-rule.ts` for the web.
- **The leak check** (`auth/leaked-password.ts`) sends the first 5 characters of the SHA-1 of the password and looks for the rest in the answer. With no answer in 2 seconds the password is accepted, so neither that service nor working offline stops anyone; the failure is logged. It runs in the `before` hook of `auth.ts`, before an invite is reserved or a reset link is consumed, so a refused password costs neither.
- **Two limits on sign-in.** Per address, Better Auth's limiter: 10 attempts in 5 minutes. Per account, `auth/sign-in-limit.ts`: 20 failed attempts, counted before the password is checked. Over it every sign-in on that account is refused, the right password included, with the same answer whether the account exists or not. Sessions already open are not touched.
- **The window of the account limit** moves with each attempt counted: failures add up until an hour passes with none. The wait is an hour from the 20th one, and a refused attempt does not extend it.
- **The way out** is to wait or to reset the password by email: a sign-in that works and a completed reset clear the counter. An instance with no email sender has only the wait.
- **What counts:** every attempt with an email, whatever Better Auth answers, until a session clears them. A request refused for its origin does not: Better Auth checks the origin of a sign-in inside the endpoint, after the hooks, so the limit runs that same check first.
- **The counter** is a row of `rate_limit` whose key is an HMAC of the email with `BETTER_AUTH_SECRET`, so the table holds no address. Changing the secret starts every count again.

## Vertical slices

Folders are named after the business (`transactions/`, `balances/`), never after framework roles (`controllers/`, `services/`). A feature folder owns everything about its feature; only its registration lines live in the composition roots ([Adding a feature](./coding-standards.md#adding-a-feature)).

What each feature folder owns: [features.md](./features.md).

`shared/api.ts` is the single Hono RPC client, with `unwrap()`.

Every query key starts with a root from `shared/query-keys.ts`. A mutation refreshes data only through `invalidateFor(queryClient, change)` in `shared/invalidation.ts`, whose graph says which roots each kind of write makes stale; `invalidation.test.ts` fails when a root is left out of it.

## Dependency order

A feature imports only from features earlier in this order:

```
admin → categories → settings → accounts → onboarding → documents → expected-incomes
           → transactions → recurring-expenses → recurring-transfers → balances → balance-adjustments → transfers → calendar
           → card-statements → spending → webhooks → budgets → bank-sync → closing → demo → user-data → landing → legal → scheduled → mcp
```

`auth/` is a foundation in both apps (the API's `email/` and `push/` too), outside the order: any feature may import them. `mcp/` is a leaf adapter at the end of the API order — no other feature may import from `features/mcp/` (`McpContext` lives in `shared/mcp-context.ts`). `settings/` sits at the front because most features read it; importing it is still following the order. `landing/` is the web's signed-out leaf: it composes `auth/` and `demo/`, and no feature imports it.

The API's `demo/` writes the rows of every feature's tables, so it sits near the end; the composition root (`index.ts`) wires its guest handoff, which keeps `auth/` from importing a feature. The API's `user-data/` (export, starting over and account deletion) reads and deletes the rows of every feature's tables too, so it follows `demo/`, and the cron's guest cleanup shares its `deleteOwnedRows`.

The API's dependency order and explicit cross-order exceptions are enforced in CI by `apps/api/src/test/feature-boundaries.test.ts`:

- **Table definitions point both ways.** A `*.schema.ts` declares foreign keys into another feature's tables, and the queries that read those tables import them the same way: `transactions/transaction.schema.ts` references `recurring-expenses`, `recurring-transfers` and `transfers`, and `balances/get-balances.ts` reads the `transfer` and `balance_adjustment` tables. Read these as data references; the order governs each feature's logic.
- **The API's `transactions/import-transactions.ts` reads and pays `recurring-expenses/`.** A charge that is a bill moves its due date in the same batch that books it, so the import calls `bill-match.ts` and `bill-payments.ts`. Those two import only the `transaction` table and the text rules of `transactions/`, never the import.
- **The API's `transactions/import-transactions.ts` reads and writes `transfers/`.** A line that is a side of a transfer joins it in the same batch (#242), and a card's payment becomes one with its other movement (#244): `transfer-match.ts` (pure) and `bank-lines.ts` hold the rules, `transfer-legs.ts` finds the candidates and joins, and `card-payment.ts` writes the new transfer. None of them imports the import. `recorded-movements.ts`, the import's reads, takes from `bill-payments.ts` the charges joined on a debit card. All the import's reads go in one `db.batch`, because D1 counts it as one query and the inbox runs the import once for each account (50 queries per request).
- **The API's `expected-incomes/` reads and links the `transaction` table.** Whether an expected income arrived is a fact of the movements (#247), so its reads and its guarded link import that schema; recording and importing call them. `income-match.ts` takes two pure text and amount rules, `transactions/named-in.ts` and `recurring-expenses/similar-amount.ts`, which bills match with too.
- **The API's `transactions/delete-transaction.ts` undoes an accept and a payment.** Deleting a movement sends its bank charge back to the inbox and puts back the due date it paid, in the same batch, so it writes `bank_sync_row` and `recurring_expense`; `list-transactions.ts` reads both, and `bank_account_link`, to say so before the delete.
- **The API's `transactions/held-charges.ts` reads `transfer.converted_from` and `transfer.bank_charge_ids`.** Converting deletes the movement, and a charge booked from the inbox as a transfer never had one, so their bank ids are only there: whatever asks if a bank charge is already in the ledger reads it too.
- **The API's `accounts/update-product.ts` checks currency-lock references.** Changing a product's currency is refused when movements exist on it, so `update-product.ts` reads `transaction`, `transfer`, and `balance_adjustment` schemas.
- **The API's `accounts/open-guard.ts` reads the `transaction` and `transfer` tables.** Every batch that moves money puts this guard first, and it has to find which sources a movement or a transfer is on now to refuse a closed one (D17). It lives in `accounts/` because features across the whole order write money. D1 takes at most 5 terms in a compound `SELECT`, so each kind of row it reads is one term, never one per column; `test/fake-d1.ts` refuses a query over that limit, as D1 does.
- **The API's `calendar/get-calendar.ts` reads `card-statements/`.** A card payment shows on its day, by the rule the reminder and the pending list use (`card-payments.ts`). `card-statements/` imports only the pure `calendar/calendar-days.ts`, never the calendar.
- **The API's `categories/` reads tables that reference a category.** `delete-category` and `merge-categories` check or reassign rows in `transaction`, `recurring_expense`, and `budget` schemas; a merge also moves the category inside `transfer.converted_from`, so undoing a conversion finds it.
- **The API's `transfers/` reads `bank_sync_row` as a data reference.** A transfer cannot tell whether an inbox row booked it, so `list-transfers.ts` reads it to expose which Undo it needs, and `delete-transfer.ts` to refuse a delete that would orphan those rows (undoing is the way out). `bank-charges.ts` reads it with `bank_account_link` to say where the charges behind a transfer go. Writing them stays bank-sync's alone, with two exceptions, each in the batch that removes the transfer: `delete-transfer.ts` puts those charges back to waiting, and `undo-transfer-conversion.ts` points a row back at the movement it restores.
- **The API's `recurring-transfers/` books due dates through `transfers/`.** `confirm-recurring-transfer.ts` calls `transferRows` and stamps `recurring_transfer_id` and `paid_due_on`; `reopen-due-date.ts` reads the `transfer` table to undo it, for `transfers/` and `bank-sync/`, and `update-recurring-transfer.ts` reads it for the last due date settled.
- **The web `balances/` opens `transfers/` one way.** A source's page (`balances/source-page.tsx`) opens the new transfer dialog, so `balances → transfers`; nothing in `transfers/` reads the balances slice. `transfers` stays after `balances` in the order because the API's `create-transfer.ts` works out a card's debt with the logic of its `balances/`.
- **The web `balances/` reads `spending/` for the overview.** The month's spent (`balances/overview-period.tsx`) comes from `useCategorySpending`, and the usual month and To watch (`balances/overview-watch.tsx`) from `useSpendingHistory`, so `balances → spending` is one way: nothing in `spending/` reads the balances slice.
- **The web `balances/` reads `budgets/` for To watch.** `balances/overview-watch.tsx` takes each budget, what is left and whether it is close through `useBudgets`; the API owns the close rule, and `balances/to-watch.ts` only applies it. Nothing in `budgets/` reads the balances slice.
- **The web `spending/` reads `budgets/` one way.** `/spending` is the one screen for both: it joins each category's spending with its budget (`spending/budgeted-spending.ts`) and opens the dialogs that change it. The join is in the web because the API's history also answers the overview and MCP, which read budgets on their own. Nothing in `budgets/` reads the spending slice.
- **The web `balances/` reads `card-statements/` one way.** A credit card's page (`balances/source-page.tsx`) renders its statement section, so `balances → card-statements`; nothing in `card-statements/` reads the balances slice.
- **The web `balances/` opens `closing/` one way.** The accounts page lists the closed sources and a source's page closes, reopens or deletes it, so `balances → closing`; nothing in `closing/` reads the balances slice.
- **The web `recurring-expenses/` reads `card-statements/` one way.** `/recurring` lists the card payments that wait beside the bills (`pending-card-payments.tsx`), as the overview does; nothing in `card-statements/` reads the recurring slice.
- **The web `calendar/` slice reads `spending/` one way.** The calendar screen presents the forecast of the next 30 days, and its month's spent comes from `useCategorySpending`, so `calendar → spending`. Both only read the spending API, and nothing in `spending/` reads the calendar slice.
- **The web `balances/` names how many bank movements wait for review.** The overview (`balances/`) shows the review count with a link to `/inbox`, so `balances → bank-sync`. Nothing in `bank-sync/` reads the balances slice.
- **The web `transactions/` never imports `bank-sync/`,** which takes its title field from it. `/transactions` shows the same review count because its route file passes `bank-sync/inbox-notice.tsx` to the page as `notice`.

The web has the same check in `apps/web/src/features/boundaries.test.ts`: every web exception above is one line of its `ALLOWED_EDGES`, and it fails on an import that goes back along one, since both directions together are a cycle.

Anything two features need that is not a domain noun moves to `shared/`, and `shared/` imports nothing from `features/`.

## Scheduled work

A daily cron (`triggers` in `wrangler.jsonc`, 13:17 UTC) runs `runScheduled` in `apps/api/src/features/scheduled/run-scheduled.ts`. It does five jobs, in order:

1. **Guest cleanup.** Deletes the guests created more than seven days ago whose sessions were all last renewed before that too, and every row they own. It reads the renewal (`session.updated_at`), not the expiry, because a session stays alive for 30 days after its last use. The batch that deletes the rows also reads the keys of their files, and the files are deleted from R2 after it, each call tried twice. A file R2 still refuses is left there and only counted (`filesLeft`, `scheduled.guest_files_left`): its row is gone, so no later run finds it. The only other way a guest is deleted is signing up, once its ledger and its files belong to the account: it has no route to delete itself (`disabledPaths` in `auth-options.ts`). An address may open 20 guests an hour.
2. **Bill reminders.** Announces the bills, recurring transfers and credit card payments due to each user who set a reminder and can be reached: an active webhook, or a push device when the VAPID keys are set. The web shell runs the same check on load, webhooks only, five times an hour at most counting only the ones with something to send (`auth/count-attempt.ts`). How a due date is announced once per channel is in `webhooks/check-due-bills.ts`, and what one check may spend is under **The time** below; the cards are read in the same batch as the bills, so they cost no query.
3. **Consent reminders.** One push to each user whose bank consent ends inside its last week.
4. **Bank sync.** Brings new movements into the review inbox. Off without `BANK_CREDENTIALS_KEY`.
5. **Monthly summary.** One push per user with a push device, from day 1 to day 7 of the user's own month, on the month before: what it spent and against the month before, and the category that rose the most (or spent the most). A month that spent nothing sends nothing. `user_settings.monthly_summary_for` claims the month before the push goes out, so it is sent once. Off without the VAPID keys, and on the days no timezone is inside its first week. D1 knows no timezone, so the cohort read takes every user still owed a summary and the clock check runs in `send-monthly-summary.ts`, before the cap.

Every user runs in its own try/catch, so one dead bank or push endpoint costs nobody else their day.

**A banned user** is in none of the cohorts of jobs 2–5 (`auth/not-banned.ts`, the same rule as `/mcp`), so nothing is sent or synced for it and it takes nobody's turn. Nothing is stamped either: once the ban is lifted or expires, the next run sends what is still due. A new cohort adds that condition.

**The summary:** each job logs one `scheduled.job_summary` line (`info`) when it ends, failed or not: the users it handled against its cohort `cap`, what it processed, `failed`, and `elapsedMs` (wall time; the Workers clock only moves on I/O). A job that is off says `enabled: false`. The line holds counts and flags only, never an id, name, amount or endpoint, and every count comes from what the job already returns: a summary never costs a query. A new job logs its own line through the same `job` wrapper.

**The limit:** D1 allows 50 queries per invocation, and a `db.batch()` counts as one. So jobs 2–4 each take a daily rotating cohort sized to fit: today 7 bill reminders, 2 consent reminders and 4 bank syncs per run. The monthly summary takes 3 users a run (7 queries) only on the days it can be due, about eight a month, and those days the bill and consent reminders shrink to 6 and 1 (`cohortSizes` in `run-scheduled.ts`). Its cohort needs no rotation: a claimed user leaves it, so the week reaches about twenty users on Free. The cost of each job per user is at the top of `run-scheduled.ts`; a new job, or a query added to one, changes those sizes. These sizes fit the Workers Free plan, so the app still runs there; Workers Paid allows 1,000 queries per invocation.

**The time:** Cloudflare gives a cron run 15 minutes, and the users of a job run one after another. So one check of the due bills starts webhook calls for 20 seconds and makes 100 at most (`webhooks/announce-notices.ts`), then starts pushes for 20 seconds more (`deliverPushes` in `push/send-push.ts`). A call already out ends by its own 5 seconds. A hook that fails, or a device that gives no answer, is left out for the rest of that check. What did not go out is not stamped, so the next check sends it; a bill is stamped only when every hook received it, so a hook that did may get it again with the same `X-DQFinance-Delivery`.

External fetches (banks, webhooks, pushes) count against the Workers subrequest limit instead: 50 per invocation on Free, 10,000 on Paid, where the instance runs. Nothing counts them in the run; three caps bound what one user adds to it: `WEBHOOK_LIMIT` hooks (`webhooks/webhooks.ts`), `PUSH_DEVICE_LIMIT` push devices (`push/save-push-subscription.ts`, the oldest go past it) and `MAX_PAGES` pages per bank account (`bank-sync/sync-link.ts`). On Free the cap can be reached: a call past it throws, and a push sent that way is stamped as sent ([#76](https://github.com/dcozargrafia/czfinance/issues/76)).

## Security headers

`apps/web/src/shared/security-headers.ts` holds the headers of every answer: `nosniff`, no framing, `Referrer-Policy: strict-origin` and HSTS for this host alone. They leave from two places, because Cloudflare serves the static files without running the Worker:

- **`src/server.ts`** adds them to the pages, the API, `/mcp` and the discovery documents.
- **`public/_headers`** adds them to the static files. A test compares the two.

**Pages also carry a content security policy, and the browser enforces it:** what the policy does not allow is blocked, and the console says what it was. To try a stricter rule, or to let everything through while a fault is fixed, rename the header to `Content-Security-Policy-Report-Only`: it then writes in the console and blocks nothing.

- **Scripts run by nonce,** a random value per page. `server.ts` creates it, passes it to TanStack Start as request context, and the router (`ssr.nonce` in `router.tsx`) puts it on every script it writes. An inline script written by hand, such as the theme one in `__root.tsx`, takes it from `useRouter().options.ssr?.nonce`.
- **Nothing may compile code from text.** Zod does by default, so `shared/zod-config.ts` turns that off, and `router.tsx` imports it first.
- **Inline styles are allowed:** the components position with `style`, and the toasts and dialogs add a `<style>`.
- **The dev server sends no policy,** because Vite writes inline scripts of its own. Check a change with `pnpm build` and `wrangler dev -c dist/server/wrangler.json` from `apps/web`.
- A new outside host (an image, a script, a request from the browser) needs its place in the policy.

## Turborepo

- Keep `"ui": "stream"` in `turbo.json`: under the TUI on Windows (ConPTY), `wrangler dev` starts but its worker answers no request.
- Keep task caching as configured: `packages/i18n` generates `src/paraglide/` during `build`, and `check-types`, `dev`, and `test` depend on `^build` so it exists first.
