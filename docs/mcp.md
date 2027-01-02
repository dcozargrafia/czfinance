# CZFinance — MCP server

The tools are listed under [Tools](#tools); the flow, the roles and the rules for writing one follow.

## Flow

```
MCP client (Claude, Cursor, …)
   │ 1. POST /mcp without a token → 401 + WWW-Authenticate: resource_metadata=…/.well-known/oauth-protected-resource/mcp
   │ 2. discovers the authorization server (/.well-known/oauth-authorization-server/api/auth)
   │ 3. registers itself (DCR: /api/auth/oauth2/register)
   │ 4. authorization code + PKCE → user signs in at <origin>/sign-in, approves at <origin>/consent
   │ 5. receives a JWT access token, audience-bound to <origin>/mcp
   ▼
apps/api  /mcp
   requireMcpAuth (Better Auth)   verifies signature (JWKS), issuer, audience, expiry, required scopes
        │ claims.sub = userId
   mcpServer.handle(request, { context: { db, userId, locale } })   (TanStack AI MCP, stateless)
        │
   transactions.tools.ts → createTransaction(ctx.context.db, ctx.context.userId, input)
```

## Roles

- **Better Auth** (`@better-auth/mcp`) is the OAuth 2.1 authorization server: discovery, DCR, authorize, token, JWKS, and token verification.
- **TanStack AI** (`@tanstack/ai-mcp/server`) is only the MCP protocol layer and never sees raw tokens.

## Guests

A **guest** is a user with no email the person owns: it explores the app, but it never hands its
ledger to an agent. Two layers keep it away from the tools:

1. **No token is issued.** The authorization endpoint refuses an anonymous session, so the agent
   never gets an access token. The refusal is a plain `403` (`GUEST_MCP_DENIED`) and not a scope
   challenge: a guest cannot fix it by granting a scope, and a challenge would send the agent
   through consent again for nothing. The rule lives in `auth.ts` (`AUTHORIZE_PATH`).
2. **`/mcp` refuses it anyway.** Every request looks up the user behind the token's `sub` and
   answers `403` when the user is anonymous, banned or gone (`mcp/mcp-access-rule.ts`). This also covers a
   token issued before the guest signed up, whose `sub` points to a user that no longer exists.

The consent page refuses too, so the agent's author sees why instead of a mystery `403`.

## Banned users

`/mcp` applies the ban of the account on every request, with the same rule as the web sign-in: a ban
with an expiry ends by itself. Unbanning a user lets its agents in again without a new authorization.

## A new password

Changing the password in Settings and resetting it from the email follow one rule: **everything is
disconnected but the device in use, the authorized agents and the push notifications of the other
devices included**. An agent with long-lived access (`offline_access`) goes too. Each agent has to be authorized again, and the user sees the consent page again.

- **Where:** `auth/password-disconnect.ts`, in a hook on the write of the password. The other sessions
  go first, then the agents and the push subscriptions, and only then is the password saved, so a
  failure leaves the old password and never the new one with something connected. The agents and the
  subscriptions go once more after it, for an agent that was renewing its token meanwhile or a device
  that was subscribing.
- **What:** the user's other sessions, consents, refresh tokens, opaque access tokens and push
  subscriptions are deleted.
- **Pushes on the device in use:** a subscription is not tied to a session, so all of them go, and the
  browser sends its own again when its session is a new one (`usePushUpdates` in the web's
  `settings/push-api.ts`). That covers the device in use after a change in Settings, and any device
  where the user signs in again.
- **At once:** `/mcp` reads an access token by its signature, and it lasts an hour. So every request also
  needs a consent of that user for that agent, no newer than the token (`mcp/mcp-access.ts`). Without
  one the answer is a `401` with the challenge, which starts the authorization again.
- **What stays:** a token with the `openid` scope, renewed after the session that authorized it ended, can
  still read the name and email it was granted at `/oauth2/userinfo` until it expires, one hour at most.

Signing out, a session that expires and a ban do not touch the consent: `offline_access` outlives them.

## Writing a tool

- Read the user from `ctx.context.userId` (type `McpContext`).
- `/mcp` requires every scope in `MCP_SCOPES`.
- Mark read-only tools with `metadata.annotations.readOnlyHint`.
- **A tool that loses data says so.** Set `destructiveHint: true` and write "Confirm with the user first." in
  its description when it removes or rewrites something the user cannot simply get back: every `delete_*`
  and `merge_*`, and the ones named in `mcp/destructive-tools.test.ts`, which checks every registered tool.
  The annotation is a hint: the client decides whether to ask.
- **Text from outside is described as data.** The title, description and `statementFullText` of a movement,
  and the note of a transfer, may be written by whoever sent the money. A tool that lists them says so in
  its description (`list_transactions`, `search_transactions`, `list_transfers`).
- Wrap a returned list in an object, so the response is a JSON object with `structuredContent`.
- A list with a page limit takes a `cursor` and returns `nextCursor` only while rows are left
  (`list_transactions`, `search_transactions`, `list_transfers`). The cursor lives in
  `shared/page-cursor.ts`; the filters must stay the same from one page to the next.
- **A description is a fixed cost.** Every client pays for the whole `tools/list` payload the moment
  it connects, so a tool description says in one sentence what the tool does, and a field
  description says only what the schema cannot: not the type, not the name, not a fact the schema
  already carries (`exclusiveMinimum`, `multipleOf`, `maxItems`, `enum`). Keep the facts a model
  needs to call correctly: amounts are decimal and not cents, dates are `YYYY-MM-DD` or an ISO 8601
  datetime, an amount is positive and the type carries the sign, which id comes from which list
  tool, a dry run before an import, and a confirmation before losing data.
- The `tools/list` payload **grows with every tool** the server publishes (`mcpTools` in
  `mcp/mcp.routes.ts`). Measure it by bundling a script that builds `createMCPServer`
  with the real tool arrays (the esbuild next to wrangler, with
  `NODE_PATH=apps/api/node_modules`), then asking the server for `tools/list`: the sources use
  extensionless imports, so plain Node cannot load them.

## Gotchas

- **Origin:** `<origin>` is the request's, passed to `createAuth` and `mcpResource`; see [architecture.md](./architecture.md#workspaces) for why the auth instance is per request.
- **DCR is a shortcut:** `@better-auth/cimd` ships only a Node transport. Switch to `cimd()` once there is a Workers-safe `fetchClientMetadataResource`.

## Importing a statement

`import_transactions` takes one source and up to 500 rows. The tool description asks the agent to parse the PDF or screenshot itself, call with `dryRun: true`, show the preview, and only then call again with `dryRun: false`; the write is one atomic `db.batch` of INSERTs of `ROWS_PER_STATEMENT` rows (`import-transactions.ts`), as many as fit in the 100 bound parameters D1 allows per statement. A row is a duplicate when it matches a recorded movement on the same source, type, amount in cents and calendar day (the user's timezone), and a statement text or a description that both of them carry matches (a row's `statementTitle`, else its title). A row that only looks like one is imported and flagged `possibleDuplicate`. The rule is `features/transactions/duplicate.ts` (pure, tested).

A row without a `categoryId` brings `suggestedCategoryId`, the category the user gave earlier movements of the same counterparty. It is only a proposal: the agent sends it back as `categoryId`, or the row is booked under "Other".

A row's `bills` are the recurring expenses the charge may be. The agent asks the user and sends the `key` as the row's `bill`; without it the charge is a separate expense, since nothing settles a bill on its own (D11). The rule is `features/recurring-expenses/bill-match.ts` (pure, tested).

## Tools

| Tool | Purpose |
| --- | --- |
| `get_settings` | The user's country, language, timezone and enabled currencies; read-only |
| `list_accounts` | Every source with its id, currency, and balance or debt; a closed one also has `closedAt`, and a tool that would move money on it answers `source_closed` (D17) |
| `get_balance_history` | Month-end assets and card debt per currency, optionally for one source |
| `create_bank`, `create_bank_account`, `create_cash_wallet` | A bank and an account in it, or a cash wallet, so an agent can set up a source end to end |
| `create_product`, `update_product`, `create_card`, `update_card` | The setup fields an agent needs, including the annual rate, the yield payout, the parent product of a pocket, brand, interest rate, and color |
| `list_categories`, `create_category`, `update_category`, `delete_category`, `merge_categories` | Categories to record movements with, and reshaping them: rename and mark, delete an unused one, or merge one into another of the same kind; `includeSystem` adds the FX-difference and fee ones |
| `create_transaction`, `list_transactions`, `summarize_transactions` | Record, query and total income and expenses |
| `search_transactions` | Find a movement by its title, description or category, one line each, newest first |
| `update_transaction`, `delete_transaction` | Correct or remove a movement, one per call (changing the category of many at once is the web app's); the fee and FX entries of a transfer belong to it and cannot change on their own. Deleting one accepted from the bank inbox sends its charge back there (`backInInbox`); `bankCharge` in `list_transactions` says so beforehand. `excluded: true` (also on `create_transaction`) keeps a movement in the balance but out of every income and expense total; `list_transactions` returns the flag, and a `search_transactions` line ends in `| excluded` only for such a movement. `refund: true` (on `create_transaction`, `update_transaction` and the rows of `import_transactions`) marks an income as money back, in an expense category: it lowers that category's spending and is not income. The agent sends it only when the user says so; `type: expense` lists refunds too, and a search line ends in `| refund` |
| `create_transfer`, `list_transfers`, `mark_transfer_received`, `update_transfer`, `delete_transfer` | Move money between the user's own sources; editing rewrites the fee and FX entries it owns, and deleting one puts both balances back. Deleting one converted from bank movements sends their charges back to the bank inbox (`backInInbox`); `bankCharges` in `list_transfers` says beforehand how many go back and how many have lost their bank. One booked straight from the inbox (`fromInbox`) is undone in the web app, and can be deleted only once its banks are disconnected. `settledRecurring` in `create_transfer` names the recurring transfer whose due date it settled |
| `adjust_balance`, `list_balance_adjustments` | Set the real balance of a source; the last 100 corrections |
| `list_recurring`, `create_recurring`, `update_recurring`, `delete_recurring` | Manage subscriptions and bills; an edit leaves past expenses as they were; `pending: true` is the "to confirm" inbox |
| `confirm_recurring`, `skip_recurring`, `undo_skip_recurring` | Work the "to confirm" inbox; a confirmation is undone with `delete_transaction` |
| `list_recurring_transfers`, `create_recurring_transfer`, `update_recurring_transfer`, `delete_recurring_transfer` | Move money between the user's own sources on a schedule; the origin is never a card |
| `confirm_recurring_transfer`, `skip_recurring_transfer`, `undo_skip_recurring_transfer` | Book or skip a due recurring transfer; a confirmation is undone with `delete_transfer` |
| `convert_recurring_expense` | Turn a recurring expense into a recurring transfer; `history` keeps its past movements as expenses or rewrites them, and `preview: true` answers first what it would rewrite |
| `convert_to_transfer`, `undo_transfer_conversion` | Turn an income and an expense that were really one transfer into that transfer, a credit card's payment included, and put them back as they were; a movement whose category was deleted since goes to "Other", named in `fallbackCategories`, and one recorded again since is not restored, counted in `alreadyRecorded` |
| `get_calendar` | Per day of the user's timezone, what moved, what falls due, card payments and the expected incomes that wait (up to 62 days) |
| `import_transactions` | Record a whole statement at once, with a dry-run preview and duplicate detection |
| `list_documents`, `delete_document` | The files attached to the user's sources, and removing one |
| `list_expected_incomes`, `create_expected_income`, `update_expected_income`, `delete_expected_income` | The money the user expects, and the first date of each that waits: before today it is late, and the forecast leaves it out |
| `confirm_expected_income`, `skip_expected_income`, `undo_expected_income_answer` | Say that an expected income arrived (it is one already recorded), that it is not coming, or take the last answer back. `create_transaction` takes `expectedIncome` to record it as such, and says in `settledIncome` which one it settled by itself; `import_transactions` says it in `settledIncomes` |
| `forecast`, `spending_by_category` | The projected balance of today and the next 30 days, with its lowest point and the card payments nobody can put an amount on yet (`uncountedCardPayments`); and what a month's expenses went to, per currency and category, beside the month before |
| `spending_history` | Whether the user spends more than usual: each category's current month so far, its average over the complete months before it (up to 12), and those months one by one |
| `list_card_cycles`, `record_card_statement` | Where each credit card stands in its cycle, with its latest statement and what is left to pay; and recording what a statement asks for after a cut (D16) |
| `list_budgets`, `set_budget`, `delete_budget` | A monthly budget per category, with what it spent and what is left |

### Only in the web app

No tool covers these writes; every other one is reachable through the tools above:

- **Setup and the account:** onboarding and the demo data, changing settings, push notifications on a device, starting over or deleting the account, and the instance's administration.
- **Correcting an opening balance** (#252): the screen announces today's balance first; `list_balance_adjustments` says which adjustment is the opening.
- **Closing:** closing, reopening or deleting an account, cash wallet or card; `list_accounts` says which are closed.
- **Files:** uploading and downloading them.
- **Bank sync:** the credentials, connecting a bank, syncing it, and the whole bank inbox (accepting or dismissing its rows).
- **Many movements at once:** changing their category or excluding them; `update_transaction` does either, one movement per call.
- **Small answers to the screen:** dismissing a subscription suggestion.

Scopes: `finance:read`, `finance:write`.
