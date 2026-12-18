# #58 — Export all my data and delete my account

Issue: https://github.com/dcozargrafia/czfinance/issues/58 (P1 next, enhancement). Branch `feat/58-export-delete-account`,
worktree `.worktrees/58-export-delete-account`. High risk (items 1 and 2): the account delete gets its own commit,
an independent verifier and native review. Plan approved by the coordinator session (Log L2–L3).

## Specs

- **S1 Export JSON.** Issue: "**Export**: a JSON of all the user's data (backup and portability)". "Export round-trips
  everything the user owns". `GET /api/user-data/export` (requireSession) answers an attachment
  `{ format: "czfinance-export", version: 1, exportedAt, user: { name, email, createdAt }, tables: { <drizzle table
  name>: rows[] } }` with one key per table in `guestOwnedTables` (`apps/api/src/features/demo/move-guest-data.ts`),
  only the caller's rows, amounts in cents, ids kept. Read with one `db.batch()` of one `SELECT … WHERE user_id = ?`
  per table (1 bound parameter each; never `inArray`).
- **S2 Export never leaks secrets.** "NUNCA: clave bancaria cifrada, tokens, sesiones, oauth, secretos de webhook."
  Excluded by explicit column projection, not by a later filter: `bank_credential.key_ciphertext`/`key_iv` (only
  `app_id`), `webhook.secret`, all of `push_subscription` (endpoint and keys are device credentials; the key is present
  with an empty array or omitted — the test pins which), `bank_connection.session_id`, `document.r2_key`, and no
  `session`, `account`, `oauth_*`, `verification` data. Test: sentinel values planted in every one of those columns do
  not appear anywhere in the serialized JSON. 401 without a session.
- **S3 Export CSV of movements.** Issue: "a CSV of movements (spreadsheet)". `GET /api/user-data/export/movements.csv`:
  one row per `transaction` of the caller (transfer legs included, with a `kind` column), columns
  `date,kind,type,amount,currency,account,category,counterparty,description` (amount via `fromCents`, dot decimal;
  names resolved, not ids). UTF-8 with BOM (Excel), RFC 4180 quoting, and formula-injection defence: a cell that
  starts with `=`, `+`, `-`, `@` (tab or CR too) is prefixed with `'` — except the numeric `amount` cell.
- **S4 Shared owned-rows delete.** Coordinator: "deleteOwnedRows compartido con el cron … va en su PROPIO commit antes
  del borrado de cuenta, con Risk items 1 y 3, y el test del cron demostrando que borra exactamente lo mismo que
  antes." `deleteOwnedRows(db, userIds)` returns the batch statements (guestOwnedTables reversed, then the auth-owned
  tables, then `user`) and `deleteAbandonedGuests` (`run-scheduled.ts`) uses it. Coverage guard by introspection
  (`sqlite_master` + `pragma table_info` over the migrated test DB): every table with a `user_id` column is in
  `guestOwnedTables` or in the auth-owned list.
- **S5 Delete my account.** Issue: "**Delete my account**: self-service deletion with the full cascade." "deleting
  leaves zero rows for that user in every user-owned table." "Deletion is destructive and user-facing: confirm with
  the password". `POST /api/user-data/delete` (requireSession), body `{ password, confirmation }` where
  `confirmation` must equal the account email (case-insensitive, trimmed) — coordinator "(a) confirmar escribiendo
  el email: sí". One `db.batch()` deletes every owned row, the auth rows (`session`, `account`, `oauth_client`,
  `oauth_refresh_token`, `oauth_access_token`, `oauth_consent`, `verification` whose `value` is the user id) and the
  `user` row: "Todo o nada: si algo falla, no queda medio borrado." Answers 200 and expires the session cookie.
  Other users' rows untouched; `invite.created_by` becomes NULL (pinned by a test against the real migration).
- **S6 Delete refusals touch nothing.** Guest → 403; confirmation ≠ email → 400; wrong password → 403; "el último
  super_admin (no puede borrarse a sí mismo si es el único)" → 409 `LAST_SUPER_ADMIN`; more than 5 attempts per hour
  per user → 429 — coordinator "(b) límite propio de 5 intentos/hora por usuario en rate_limit: sí". On every refusal
  the user's row counts are unchanged, no bank revoke, no R2 delete.
- **S7 Delete side effects, best effort.** "la sesión de Enable Banking (revocar best effort, como el borrado de
  credenciales)": revoke each stored session before the batch (it needs the key the batch deletes); a failure is
  logged and the delete goes on. "los documentos subidos a R2 … para un usuario real deberían borrarse": after the
  batch commits, delete the user's R2 keys in one call; a failure is logged and the answer is still 200.
- **S8 Settings UI.** "En Ajustes, poné tu UI en un componente/sección propios para no chocar en settings-page.tsx
  más que con una línea." Section with Export JSON / Export CSV buttons and Delete my account: a dialog with the
  consequences, a password field and a "type your email to confirm" field; the destructive button stays disabled until
  the email matches; inline errors. After success: react-query cache cleared and navigation to `/sign-in?deleted=1`,
  which shows "Your account and all its data were deleted." Guests see the export, not the delete.
- **S9 Docs.** "docs/screens.md (/settings), la página de privacidad si dice que no hay borrado en la app, fila de
  divergencia en docs/fork.md + docs/divergences/<área>.md (siguiente libre: D26)" — area `small.md`.

## Tasks

| ID | Specs | Route | Risk | Commit |
| --- | --- | --- | --- | --- |
| T1 | S1–S3 | worker | item 2 | `c0388d3` |
| T2 | S4 | worker | items 1, 3 | `d2ba67c` |
| T3 | S5–S7 | worker + gentle-ai-verify + native review | items 1, 2 | `1740401` |
| T4 | S8–S9 | worker | none expected | this commit |

## Log

- **L1** (coordinator relaying Dani, 2026-12-18): issue #58 "Export all my data and delete my account" — Export: JSON
  of all user data + CSV of movements; self-service delete with full cascade; high risk items 1 and 2; two phases;
  independent verifier + native review in phase 2; settings UI in its own section, one line in settings-page.tsx;
  tests: zero rows per table and other user untouched, export complete without secrets, wrong password deletes
  nothing; worktree only; docs screens.md, privacy, fork.md D26; checks
  `pnpm check-types && NODE_OPTIONS=--no-warnings pnpm test && pnpm build`; do not commit `routeTree.gen.ts`; no push.
- **L2** Phase 1 plan sent; coordinator approved with (a) email confirmation, (b) own 5/hour limit, (c) shared
  `deleteOwnedRows` in its own commit (Risk items 1 and 3), plus: test that `invite.created_by` is really
  `ON DELETE SET NULL` in the migration; test `verification WHERE value = userId` with a real reset token; keep the
  coverage guard; D26 in `docs/divergences/small.md`. Commits: 1 export, 2 deleteOwnedRows, 3 delete, 4 web+i18n+docs;
  assess per commit.
- **L3** Routes live under `/api/user-data/*` (feature folder `features/user-data/`), not `/api/account/*`: `/api/accounts`
  already means bank accounts (GLOSSARY).
