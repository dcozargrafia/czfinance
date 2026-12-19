# Divergences — Small local choices (D1–D5, D16, D19–D21, D26)

Index and rules: [fork.md](../fork.md). How to refresh, send back upstream and keep merges cheap: [fork-workflow.md](../fork-workflow.md).

## D1

| How | Detail |
| --- | --- |
| What | A throttled session read no longer signs the user out |
| Files | `apps/api/src/features/auth/auth.ts`, `apps/api/src/features/auth/rate-limit.test.ts`, `apps/web/src/features/settings/session-guard.ts`, `apps/web/src/test/session-guard.test.tsx`, and the two docs that claimed the limiter was in memory: `docs/plans/2026-10-20-email-design.md`, `odd/tasks/transactional-email.md` |
| Our commits | `ac9eb02` (PR #9) |
| Why | `GET /get-session` fell under Better Auth's 60/minute per-IP rule, link-hover preloads burned it, and the shell read the 429 as signed out. Any deployment hits this |
| Upstream | **Candidate, first choice.** A bug fix with no local assumptions, and upstream still has neither half: `get-session` appears nowhere in its `auth.ts`, and its `session-guard.ts` still reads the session without checking the error |

## D2

| How | Detail |
| --- | --- |
| What | Local notes in `AGENTS.md` |
| Files | `AGENTS.md` |
| Our commits | `266cf3f` (dual Pi sessions and `mem_save`), `3921dcb` (Node 24 sqlite warning) |
| Why | How this checkout is run; the Node 24 note explains a test failure that is not a defect |
| Upstream | Never as-is. The Node 24 note could go upstream as a test fix, not as a note |

## D3

| How | Detail |
| --- | --- |
| What | This fork's branch protection, and the way its pull requests land |
| Files | `docs/branching.md` |
| Our commits | `8e73a3d` (the protection enabled on `main`), `5def609` (stacked pull requests land through `develop`) |
| Why | Describes `main` protected with pull requests only, admins enforced, and releases merged through the GitHub UI; also the stacked-PR rule, written after a child merged into its parent's branch left its work stranded outside `develop` |
| Upstream | Never. It documents this fork's repository settings and workflow |

## D4

| How | Detail |
| --- | --- |
| What | Gentle Graph artifacts ignored |
| Files | `.gitignore` |
| Our commits | `b49e123` |
| Why | A local indexing tool's regenerable files |
| Upstream | Never |

## D5

| How | Detail |
| --- | --- |
| What | The pre-commit hook is executable |
| Files | `.githooks/pre-commit` (mode `100644` → `100755`; the content is the same blob, `7e56100`) |
| Our commits | `1f11c14` |
| Why | Without the bit, `git` never runs the hook and the 5,000-token size check silently does nothing |
| Upstream | **Candidate.** Checked on 2026-12-10: upstream still carries `100644` on that same blob, so every contributor there is skipping the hook. The fix is one `chmod +x` |

## D16

| How | Detail |
| --- | --- |
| What | The pre-commit size check is two-tiered: 5,000 tokens (20,000 bytes) for code, 12,000 tokens (48,000 bytes) for `*.md` files and the repository-root `design/` folder. The tier is chosen by path, and the root `design/` folder is the only `design` that moves up: a nested one such as `apps/web/src/design/` stays in the code tier. An earlier version of this change matched `/design/` anywhere in the path, which let a 21,000-byte `.ts` under a nested `design/` folder pass with exit 0 while the same file at the root was refused; a test now pins the corrected behaviour |
| Files | `scripts/check-file-size.mjs`, `scripts/check-file-size.test.mjs`, `CODING_STANDARDS.md` |
| Our commits | This branch (`chore/file-size-two-tier`) |
| Why | The single 5,000-token limit refused prose and reference files that an agent reads in sections, while five authored code files already sit between 18,051 and 19,916 bytes, so loosening the code tier was not an option |
| Upstream | **Candidate.** Checked on 2026-12-17: `upstream/develop` has the script but carries a single 5,000-token tier (`TOKEN_LIMIT`, no doc tier, no `limitFor`), so the split is ours alone. The `*.md` half could travel; the root `design/` half depends on this fork's design-canvas convention, which upstream does not have |

## D19

| How | Detail |
| --- | --- |
| What | A Web App Manifest: `name` and `short_name` CZFinance, `start_url` `/overview`, `display` `standalone`, `theme_color` and `background_color` the light `canvas` token (`#faf9f6`), and the kit's 192 px, 512 px and maskable 512 px icons, linked from the root `<head>` |
| Files | `apps/web/public/manifest.webmanifest`, `apps/web/public/icon-192.png` and `icon-maskable-512.png` (copied unchanged from the cozar kit, `cz/brand/out/png`), `apps/web/src/routes/__root.tsx`, the brand table of `DESIGN.md` |
| Our commits | This branch (`feat/52-web-app-manifest`) |
| Why | Without a manifest, iOS 16.4–17 delivers web push only to a home-screen app whose manifest declares `standalone`, so push was likely not reaching iPhones; on newer iOS it still supplies the name, icon and start URL |
| Upstream | **Candidate in shape, not in content.** Checked on 2026-12-18: `upstream/develop` has no manifest. The file and the `<link>` could travel, but with upstream's own name, colors and icons, since ours are this fork's brand (D8) |

## D20

| How | Detail |
| --- | --- |
| What | `apps/web` pins `typescript` on exactly `7.0.2`, the version the root and `apps/api` already pin, instead of `^6.0.2`; the lockfile drops `typescript@6.0.3`. The web compiled on 7 with no source change |
| Files | `apps/web/package.json`, `pnpm-lock.yaml` |
| Our commits | This branch (`chore/53-one-typescript-version`) |
| Why | The web consumes the API's types through the Hono RPC client (`AppType`), so two compilers were checking the same types with different engines for no gain |
| Upstream | **Candidate.** Checked on 2026-12-18 against `upstream/develop` at `b342114`: the root and `apps/api` pin `7.0.2` there too, and `apps/web` still has `^6.0.2`. The change is the one specifier plus the lockfile |

## D21

| How | Detail |
| --- | --- |
| What | The daily cron announces a due recurring expense or recurring transfer by web push (`bill_due`, `recurring_transfer_due`) as well as by webhook. Webhooks keep their own `notified_on` stamp and retry rule; push gets its own nullable `push_notified_on` stamp, written when the user had at least one device whatever the send outcome, so opening the app (which runs the webhook check) never silences the cron push. The cron cohort takes users with an active webhook or, when VAPID keys are set, a push subscription; the lead-days setting moves to the Notifications section and its keys are `notifications_lead_*`. Worst case stays 4 D1 queries per user, cohorts 7/2/4 |
| Files | `apps/api/migrations/0030_calm_shadowcat.sql` (and its snapshot), `recurring-expense.schema.ts`, `recurring-transfer.schema.ts`, `features/webhooks/check-due-bills.ts`, `features/scheduled/run-scheduled.ts`, `features/push/send-push.ts`, `features/push/push-copy.ts`, `features/recurring-transfers/convert-recurring-expense.ts`, both i18n catalogs, `apps/web/src/features/settings/push-section.tsx`, `webhooks-block.tsx`, `docs/architecture.md`, `docs/screens.md` |
| Our commits | `905813b` (migration), `648edd4` (cron and push), `8649ff6` (settings and copy) and the commit carrying this row |
| Why | Issue #55: without it a user with notifications on and no webhook never hears that a charge is due. Recurring transfers are this fork's (D11), and upstream announces neither by push |
| Upstream | **Candidate.** Checked on 2026-12-18 against `upstream/develop` at `b342114`: its `check-due-bills.ts` only calls webhooks and its `push-copy.ts` has no `bill_due` or `recurring_transfer_due`, and it has no recurring transfers (D11). The push for due bills could travel on its own; the transfer half depends on D11 |

## D26

| How | Detail |
| --- | --- |
| What | Export all my data and delete my account (#58). `GET /api/user-data/export` answers a JSON attachment with every owned table, `GET /api/user-data/export/movements.csv` a UTF-8 BOM CSV of the movements with formula-injection defence, and `POST /api/user-data/delete` an atomic batch delete of every owned row, the auth rows and the user row, revoking bank consents and deleting R2 documents best effort and expiring the session cookies. Settings gains a Data and account section that downloads the JSON and CSV and deletes the account after the password and a typed email confirmation (matching the account email case-insensitively, trimmed), then clears the react-query cache and lands on `/sign-in?deleted=1`, which shows a notice; a guest sees only the export |
| Files | `apps/api/src/features/user-data/*` (routes, export, CSV, `deleteOwnedRows`, account delete and their tests), `apps/api/src/features/scheduled/run-scheduled.ts`, `apps/api/src/features/documents/document-bucket.ts`, `apps/api/src/index.ts`, `apps/api/src/shared/errors.ts`, `apps/web/src/features/settings/account-data-api.ts`, `apps/web/src/features/settings/sections/account-data-section.tsx`, `apps/web/src/features/settings/settings-page.tsx`, `apps/web/src/routes/sign-in.tsx`, `apps/web/src/test/fake-api.ts` and the new component tests, both i18n catalogs, `docs/architecture.md`, `docs/screens.md` |
| Our commits | `c0388d3` (export), `d2ba67c` (shared owned-rows delete), `1740401` (delete account), plus this branch's web, catalog and docs commit |
| Why | Issue #58: the app had no way to take a copy of the data or delete the account from the app, and the privacy page told the user to contact the operator. Portability and erasure belong to the person the data is about, and the delete must leave zero rows in every owned table without touching other users |
| Upstream | **Candidate.** Checked on 2026-12-18 against `upstream/develop` at `b342114`: upstream has no `features/user-data` folder, no `/api/user-data` route and no export or account deletion in Settings or on its privacy page. Nothing here depends on this fork besides the shared owned-rows list, which upstream does not have either |
