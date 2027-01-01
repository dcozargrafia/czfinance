# Checks for this app

Each check is a question to answer with code. IDs are stable, because [owasp.md](owasp.md) points at them: a retired ID is never used again.

This file is public. A check says what to look for, never that something is wrong today.

Paths without a root are under `apps/api/src/`. **Start at** is where to begin, not all there is: find the rest by searching, so a feature added since is not missed.

## Whose data (OWN)

The rule: every query on user data filters by `userId`, which comes only from the session or the MCP token. Anyone can sign up on an open instance, so "a signed-in user" is an attacker.

- **OWN-1. Does every read, update and delete of a user-owned table filter by the owner?** User-owned tables are the ones that call `ownerId()` (`features/auth/owner.ts`). Include joins, subqueries, `exists`, `db.batch` and raw `sql`. A lookup that checks the owner followed by a write by `id` alone is fine only when nothing can change in between. Guarded by: `test/ownership.test.ts`, which lists its use cases by hand, so look for the ones it lacks.
- **OWN-2. Is every ID the client sends checked to be the caller's before it is stored or used?** Sources, categories, transfers, links, statements, inbox rows: a foreign key proves that a row exists, not whose it is. Lists of IDs, and IDs inside nested objects, count too. Start at: `features/accounts/source.ts` and each `*Input` schema with a field that ends in `Id` or `Ids`.
- **OWN-3. Do cursors, filters, search and totals stay inside the owner?** A cursor is client input. Start at: `shared/page-cursor.ts`, the `/page` routes.
- **OWN-4. Can a request set a field it should not?** `userId`, `role`, state stamps, the external IDs of bank charges. Look for input spread into `.values()` or `.set()`, and for schemas that let unknown keys through.

## Sessions and passwords (AUTH)

- **AUTH-1. Does every route have its guard?** Compare the routes the app registers with `requireSession` and `requireSuperAdmin`, and justify each public one. Middleware order matters: a route added before `.use()` has no guard. Guarded by: `test/route-guards.test.ts`; read its `PUBLIC_PREFIXES`.
- **AUTH-2. Does losing access take effect everywhere?** Sign-out, a new password, a reset, a ban and a deleted account, each against the other sessions, the agents, the push subscriptions and work already queued. The intended rules are in `docs/mcp.md`. Start at: `features/auth/password-disconnect.ts`.
- **AUTH-3. Are credentials protected from guessing, and accounts from being discovered?** Rate limits by path and by IP, the paths that check a password outside Better Auth, and answers or timings that tell whether an email has an account. Start at: `features/auth/auth-options.ts`, `features/user-data/confirm-identity.ts`. Better Auth's limits do not cover the REST routes.
- **AUTH-4. Are cookies, tokens and links well made?** Cookie flags, session length, single use and expiry of reset links, random values from `crypto`, comparisons in constant time, and the origin a link is built from.
- **AUTH-5. Are passwords strong enough and stored slowly?** The hash and its cost, the minimum length, common or leaked passwords, and what more protects an administrator's account.

## Administration and guests (ADMIN, GUEST)

- **ADMIN-1. Can a normal user become `super_admin`, or do what one does?** `/api/admin/*` and Better Auth's own `/api/auth/admin/*`, the first sign-up of an instance, and `SUPER_ADMIN_EMAIL`: who can own that address when emails are not verified. Start at: `features/auth/auth.ts` (hooks), `features/admin/auth-access.ts`.
- **ADMIN-2. How far does an administrator reach?** They manage users, not ledgers: look for a way to another user's money data, and for a way to leave the instance with no administrator.
- **ADMIN-3. Do the registration rules hold?** `closed` and `invite_only` against every way of creating a user, invite use counts under concurrent sign-ups, expiry, revocation, the email an invite is tied to, and invite tokens stored only as a hash.
- **ADMIN-4. Does each role grant only what the web uses?** Each permission of a role opens routes of Better Auth's admin plugin, whether a screen calls them or not. List the permissions, the routes each one opens and the calls the web makes, and justify what is left over. A new version of the plugin can add routes under a permission already granted. Start at: `superAdminRole` in `features/auth/auth-options.ts`, `apps/web/src/features/admin/admin-api.ts`. Guarded by: `features/auth/admin-role.test.ts`.
- **GUEST-1. Is a guest kept out of what the app sends outside?** Webhooks, bank credentials, agents and anything new that calls out or costs money, by REST and by MCP. Also the hand-over when a guest signs up: its ledger moves to that account only. Start at: the `*-guest-rule.ts` files, `features/demo/move-guest-data.ts`.

## Agents: OAuth and MCP (MCP)

- **MCP-1. Can a token be got or used without the user's consent?** Client registration is open, so the client is hostile: redirect URIs, PKCE, the name and link the consent page shows, whether consent can be given by a click the user did not mean, scope upgrades, codes used twice. Start at: `features/auth/auth.ts` (`mcp({…})`), `apps/web/src/routes/consent.tsx`.
- **MCP-2. Do the tools obey the same rules as the routes?** Every tool takes the user from `ctx.context.userId`, and goes through the use case that holds the ownership, guest and limit rules. Look for a rule that lives only in a `*.routes.ts` or in the web. Read-only hints must be true. Start at: `features/*/*.tools.ts`.
- **MCP-3. Is the token checked in full, on each request?** Signature, issuer, audience, expiry, scopes, the consent, and the state of the account. Start at: `features/mcp/mcp.routes.ts`, `mcp-access.ts`.
- **MCP-4. What can a text written by somebody else make an agent do?** A bank's movement text, a payee, a document name: strangers choose them, and an agent reads them beside tools that write, delete or create a webhook. Look at what a tool returns that a third party wrote, how it is told apart, and the worst a misled agent can do with the tools it has, sending data out included.

## Bank connection (BANK)

- **BANK-1. Does the bank key stay sealed?** Encrypted with the owner as additional data, a new IV each time, opened only to sign, and absent from answers, errors, logs, exports and tools. The same for bank session IDs. Start at: `shared/aes-gcm.ts`, `features/bank-sync/read-credentials.ts`, `save-credentials.ts`.
- **BANK-2. Can the authorization be hijacked or replayed?** The `state` is random, single use, expires, and belongs to the user of the session; the redirect goes only to this app. Start at: `start-connection.ts`, `bank-callback.ts`.
- **BANK-3. Is what the bank answers treated as untrusted?** Types, sizes, amounts, dates, currencies, number of pages, timeouts, and the address the browser is sent to. Start at: `enable-banking-client.ts`, `bank-movement.ts`, `sync-link.ts`.

## Calls the app makes (OUT)

- **OUT-1. Can a user make the Worker call an address it should not?** Every `fetch` whose URL comes from a user or a provider: checked by `publicUrl` on save and on send, redirects refused, nothing of the answer given back beyond its status, and a limit on how much of it is read. Host tricks: other ways to write an IP, IPv6, names that resolve to a private address. Start at: `shared/public-url.ts`, `webhooks/deliver-webhook.ts`, `push/send-push.ts`, `email/`.
- **OUT-2. Can the receiver trust a webhook, and is its secret safe?** The signature covers the time and the exact body; the secret is not shown again, exported or logged. Start at: `webhooks/webhook-signature.ts`.
- **OUT-3. Is everything that leaves encrypted, with no way back to plain text?** Email above all, where the connection can start in the clear. Start at: `email/smtp-client.ts`, `email/smtp-sockets.ts`.
- **OUT-4. How many calls out can one request cause?** For each route, tool and job that reaches a webhook, a push service, an email provider or a bank, multiply what it loops over: rows, receivers, pages, retries. Look for the number that caps each factor, a time limit for each call and one for all of them, and how often the same user can ask again. Start at: `webhooks/check-due-bills.ts`, `webhooks/announce-notices.ts`, `push/send-push.ts`, `features/bank-sync/sync-link.ts`.

## Files, export and deletion (FILE, DATA)

- **FILE-1. Can a document be read by anyone but its owner, or run in the app's origin?** The owner is checked before R2, the key does not come from the file name, and a download has a fixed type and `attachment`. Start at: `features/documents/`.
- **FILE-2. Are type and size limits applied before the cost is paid?** Note what is read into memory before the limit, and what one user can store in total.
- **DATA-1. Does any answer carry more than it should?** Hashes, tokens, secrets, internal IDs of others, whole rows from `select()`. The export picks its columns one by one: compare them with the tables. Start at: `features/user-data/export-user-data.ts`, the `*View` functions.
- **DATA-2. Is the CSV safe to open in a spreadsheet?** Every column with text a user or a bank wrote. Start at: `features/user-data/csv-encode.ts`.
- **DATA-3. Does erasing erase, and ask first?** Starting over and deleting the account confirm the identity, and reach every table, R2 and the bank consents; what is left behind is known. Start at: `features/user-data/delete-owned-rows.ts`, `delete-account.ts`.

## Injection (INJ)

- **INJ-1. Is every SQL value bound?** Search `sql.raw`, and `sql` templates with text put together by hand. Column names chosen by the client come from a fixed list. `like` patterns escape their wildcards when that matters.
- **INJ-2. Can text reach the page as HTML or script?** `dangerouslySetInnerHTML`, `href` and redirects from data or from the query string (`javascript:`, another site), the service worker (`apps/web/public/push-sw.js`), and the HTML of the emails.
- **INJ-3. Can text break the protocol it travels in?** Email headers and SMTP commands, `Content-Disposition`, and headers copied from the request to the bank. Start at: `features/email/smtp-client.ts`, `features/bank-sync/psu-headers.ts`.

## The Worker and the browser (WEB)

- **WEB-1. Which security headers does each kind of answer send?** Pages, API, downloads, and the sign-in and consent pages above all: framing, content type, referrer, CSP, HSTS, and caching of answers with personal data. Check the real answers of the built app, because headers can come from the code or from the platform and `pnpm dev` sends no CSP. Start at: `docs/architecture.md#security-headers`. The ones Cloudflare adds in production cannot be seen from here: say so.
- **WEB-2. Can another site act for a signed-in user?** The `SameSite` of the cookie, routes that change state by `GET` or accept a form or a plain-text body, CORS, and Better Auth's trusted origins. The app builds its own origin from the request: what an unexpected `Host` can change.
- **WEB-3. What does the web app run on the server on its own?** TanStack Start answers everything that is not `/api/*`, `/.well-known/*` or `/mcp`, outside Hono's guards. A server function (`createServerFn`) is a public endpoint whatever page calls it, so one that reads user data or a secret needs its own session check. Look also at what a loader puts in the HTML, and for server code or secrets in the client bundle. Start at: `apps/web/src/server.ts`, a search for `createServerFn`.

## Limits (LIMIT)

- **LIMIT-1. What can one user, or somebody with no account, make the app spend?** Requests, D1 reads and writes, R2, email, bank calls, client registrations, guests. Look for lists with no maximum in the input schemas, and for texts with no maximum length.
- **LIMIT-2. Can one user take the daily run from the others?** The cohorts, the caps for each user and the 50 queries per invocation. Start at: `features/scheduled/run-scheduled.ts`.
- **LIMIT-3. What happens when two requests race?** Limits that count and then insert, single-use values, accepting or undoing twice, money moved in more than one statement outside `db.batch`. A harmless race with a comment that says so is not a finding.

## Errors and logs (ERR, LOG)

- **ERR-1. Do errors keep the inside in?** Stacks, SQL, provider texts and IDs of others in an answer, by REST, MCP and the web's server rendering. Start at: `shared/http.ts`, `features/mcp/tool-handler.ts`.
- **ERR-2. When something fails, does it fail closed?** A `catch` that lets the request go on, a missing secret or binding, a guard whose read fails, half-finished revocations and deletions.
- **ERR-3. If work is cut off halfway, is what remains still right?** Several writes outside one `db.batch`, or D1 together with R2, the bank or an email. Look at what a retry does.
- **LOG-1. Do the logs keep out secrets and personal data?** Tokens, keys, emails, amounts, bank texts, and error objects that carry them. Start at: `shared/log.ts`, every `console.*`.
- **LOG-2. Would the maintainer find out about an attack?** Which security events leave a trace (failed sign-ins, role changes, refused tokens, new credentials) and whether anything warns about them. Start at: `features/auth/auth-events.ts`. An absence is a gap to report as Low, not an exploit.

## Configuration and inventory (CONF)

- **CONF-1. Are secrets only where they belong?** The tracked files and the git history (`git log --all -p -G'<pattern>'`, with patterns such as `BEGIN .*PRIVATE KEY`), `wrangler.jsonc`, the client bundle after `pnpm build`, examples and tests. Defaults: what the app does when a secret is absent or weak.
- **CONF-2. Is anything exposed that nobody needs?** Development routes, source maps, Better Auth endpoints the app does not use, and the `workers.dev` address beside the domain, where each hostname is its own OAuth issuer.
- **CONF-3. Do the docs say what exists?** Routes and tools against `docs/mcp.md` and `docs/features.md`: a surface nobody wrote down is one nobody reviews.

## Dependencies and CI (DEP, CI)

- **DEP-1. Does a known vulnerability reach the app?** `pnpm audit --prod`, then for each advisory: is the package in the Worker or the client bundle, and does this app call the affected part? After `pnpm build`, the `.map` files under `apps/web/dist/server` name what the Worker bundles; the client has none, so search its files for the package's code. `--prod` counts optional peers that never ship, so its totals say little. Report the ones that reach it, and give the count of the rest with the reason. Plain `pnpm audit` for what runs on the machine of whoever develops and in CI.
- **DEP-2. Can a dependency run code or change without being noticed?** The lockfile is frozen in CI, install scripts are limited to `allowBuilds`, and `minimumReleaseAgeExclude`, `overrides` and any dependency from git or a URL have a reason. In a change: is each new package the one meant, is it needed, and does the lockfile match the manifest?
- **DEP-3. Would anyone hear about a new vulnerability between two audits?** And is any dependency abandoned or out of support?
- **CI-1. Can a pull request from outside reach a secret or a deploy?** Triggers, `permissions`, conditions, actions pinned to a tag or a commit, and `${{ }}` with text from outside inside a `run`. Start at: `.github/workflows/`.
- **CI-2. Is what reaches production what was reviewed?** Who can push to `main`, what the deploy does before and after, and what an agent working in this repository can run: `.claude/`, the skills and the hooks in `scripts/install-hooks.mjs`.
