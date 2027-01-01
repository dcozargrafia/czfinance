# CZFinance — coding standards

## Naming

- Files and folders are `kebab-case`, with a suffix for the role: `.schema.ts`, `.routes.ts`, `.tools.ts`, `.test.ts`, `-api.ts`, `-page.tsx`, `-dialog.tsx`.
- Use cases are verb-first, file and function alike: `create-transaction.ts` → `createTransaction`.
- Zod input schemas are `<useCase>Input` (`createTransactionInput`); their inferred types are PascalCase (`CreateTransactionInput`).
- Database: singular `snake_case` tables (`transaction`), `snake_case` columns, `camelCase` Drizzle fields.
- MCP tools are `snake_case` verbs (`create_transaction`).

## Code style

Prettier formats the code: [`.prettierrc.json`](../.prettierrc.json) holds the style and [`.prettierignore`](../.prettierignore) what it leaves alone (Markdown, generated files, third-party skills). `pnpm format` and `pnpm format:check` run Prettier on the files git would commit ([`scripts/prettier-git-files.mjs`](../scripts/prettier-git-files.mjs)), so local tool state that a nested or global git ignore hides (`.atl/`, `.claude/settings.local.json`) never fails the check; a file only Prettier should skip still goes in `.prettierignore`. Run `pnpm format` before committing; CI fails the `check` job on any file `pnpm format:check` reports. The one-time reformat is listed in [`.git-blame-ignore-revs`](../.git-blame-ignore-revs); run `git config blame.ignoreRevsFile .git-blame-ignore-revs` once so local `git blame` skips it.

## Types and input validation

- Outside tests, `any` lives only in the shim `apps/web/src/shared/api-globals.d.ts`.
- Parse every external input with zod at the boundary: HTTP bodies and query strings, MCP tool arguments, and env-dependent config.

## Tests

New non-trivial logic (money, FX, dates, ownership, branching) ships with a `node:test` file beside it (`*.test.ts`, run by `pnpm test`). Keep pure rules in their own files, apart from the database work, so they test without D1.

The API's tests never reach the network: `src/test/no-network.ts` replaces `fetch`, answers the leaked-password check with no match and fails any other call. A test that needs an answer mocks `fetch` itself.

UI flows that write through the API (a multi-mutation form, a preview then commit, an inline error) get a component smoke test (`*.test.tsx`, run by `pnpm test` too). It renders with Testing Library against `src/test/fake-api.ts`, which stands in for `shared/api.ts` and records each call, so no Worker is needed. Mock a heavy child (`DialogPanel`, a combobox) when only the flow's logic is under test.

## Errors

Use cases throw `AppError(code, status)`; `onError` in `apps/api/src/shared/http.ts` renders every error response. A new code needs a message key in both catalogs and an entry in `ERROR_CODES` (`shared/errors.ts`).

In the web, a read (GET) ends with an error after 15 s with no answer; a write has no limit, because one cut in the browser may have been saved, and repeating it would record it twice (`shared/api.ts`). A download opts out with `withoutTimeLimit`, and a preview that reads through a POST opts in with `asRead()`. The one write with that limit is the demo data (`features/demo/demo-api.ts`), which the API writes only once, however often it is asked. A failed read is repeated once by itself, except one that was refused (4xx other than 429) or that waited its 15 s (`shared/read-defaults.ts`). No screen shows the browser's own message: a call through `authClient`, which can throw it, turns it into `networkError()`. Nor Better Auth's, which is always in English: a refusal goes through `authErrorMessage` (`features/auth/auth-error.ts`), which words it by its code. A new code thrown with `APIError` in the API goes in one of its two lists, or the screen reads `error_generic`; `auth-error.test.ts` checks it. Next to a retry button, a failure with no message of its own reads `error_load` (`shared/load-failure.ts`); in a form or an action it reads `error_generic`.

## Logs

The API writes only through `log` (`apps/api/src/shared/log.ts`), one JSON line per event: `log.error('bank_sync.link_failed', { linkId, error })`. The Workers runtime keeps them for seven days.

- **Pass the error itself, as `error`,** never its `message`. The logger keeps the name, the SQL with its `?`, the causes and the stack, and leaves out the values: whatever it does not recognise is cut short.
- **The other fields are ids, counts, codes and states.** Never an email, a password, a token, an amount or a text that a user or a bank wrote. A path goes through `safePath`.
- **An unexpected failure is logged once, where it is answered:** `onError` for REST and Better Auth, `toolHandler` for MCP, `runScheduled` for the cron. Log it elsewhere only when the code goes on without failing.
- Better Auth's own messages arrive as `auth.library` (`features/auth/auth-options.ts`).

**The access log** is part of these lines: who could not get in, and who changed what somebody may do. `features/auth/auth-events.ts` holds every event, and a new check of a password or a new limit on access writes its own through it.

| Event | Fields, besides `requestId` |
| --- | --- |
| `auth.sign_in_failed` | `reason` (Better Auth's code), `userId`, or `null` when the email has no account |
| `auth.password_check_failed` | `userId`, `action`: `change_password`, `delete_account` or `start_over` |
| `auth.limit_reached` | `path`, and `userId` when the limit is the user's: `null` on a sign-in whose email has no account |
| `auth.role_changed` | `actorId`, `targetId`, `role`; `actorId` is `null` when the instance makes its first super_admin |
| `auth.user_banned`, `auth.user_unbanned` | `actorId`, `targetId`, and `expiresInSeconds` for a ban (`null` for no end) |

## Internationalization

The decisions (explicit server locale, locale per request, the `{ code, message }` error shape, English tool descriptions) are in [design D13](./domain.md#internationalization-d13). In code:

- Every user-facing string, UI and error text alike, is a key in both `packages/i18n/messages/en.json` and `es.json`.
- The API resolves the request locale in `shared/locale.ts`.
- Format money and dates only through each app's `shared/money.ts` and `shared/dates.ts`.
- `LocaleSwitch` (`features/auth`) persists a signed-in user's choice through `PATCH /api/settings`, because the signed-in shell applies the saved preference on load.

## Generated files

Change a generated file by rerunning its generator: `features/auth/auth.schema.ts` (`pnpm --filter @dqfinance/api auth:schema`), `migrations/` (`db:generate`), `worker-configuration.d.ts` (`cf-typegen`), `routeTree.gen.ts` (`pnpm --filter @dqfinance/web generate-routes`; `dev`, `build` and `check-types` run it too), `packages/i18n/src/paraglide/`.

## Adding a feature

### API

1. Create `src/features/<feature>/` with `<entity>.schema.ts` (owner column from `features/auth/owner.ts`), one file per use case, `<feature>.routes.ts`, and `<feature>.tools.ts`.
2. Register the schema in `src/db.ts`, the routes in `src/index.ts` (`.route('/api/<feature>', ...)`), and the tools in `src/features/mcp/mcp.routes.ts`.
3. Run `pnpm --filter @dqfinance/api db:generate`, then `db:migrate:local`, and commit the generated SQL in `migrations/`.
4. Register every new error code as in [Errors](#errors).

### Web

1. Create `src/features/<feature>/` with `<feature>-api.ts` (TanStack Query options and hooks over `shared/api`) and its components.
2. Add a route file under `src/routes/_app/` that only composes the feature page component.
3. Take components from `@dqfinance/ui/<name>`; add new ones as [components.md](./components.md#adding-a-component) says.

## React Doctor

Not in the hook: run `pnpm lint:react` when you finish React work and fix what it finds in the files you touched. Its effect and re-render findings are the ones worth acting on.

## Pre-commit: file size

`.githooks/pre-commit` refuses a commit when a staged file exceeds its tier's limit (1 token = 4 bytes): **5,000 tokens** (20,000 bytes) for code, and **12,000 tokens** (48,000 bytes) for prose and reference: any `*.md` file not already ignored, and anything under the repository-root `design/` folder. Ignored paths keep priority over both tiers, and a failure report names the limit each file broke.

- It measures the **staged blob**, so a partially staged file is judged on what will be committed.
- It skips what no agent authors: lockfiles, codegen, installed skills under `.agents/skills/`, build output, binaries, and media. The list is `IGNORED` in `scripts/check-file-size.mjs`; add a pattern there when a new generator appears.
- `packages/i18n/messages/*.json` is exempt: Paraglide keeps one catalog per locale, so a catalog grows with every feature and is not a file to split.
