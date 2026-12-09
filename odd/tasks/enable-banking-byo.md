# Bank sync with per-user Enable Banking credentials

Each user may connect their own European bank accounts through their own Enable Banking application; synced movements wait in a review inbox. Fork-only feature for family and trusted users.
Design (read it fully, it is part of the spec): [docs/plans/2026-12-08-enable-banking-byo-design.md](../../docs/plans/2026-12-08-enable-banking-byo-design.md). Branch `feat/enable-banking-byo`, worktree `.worktrees/enable-banking-byo`.

## Specs

- **S1** — Bring your own credentials: "con la posibilidad de que el usuario que lo quiera utilizar traiga sus propias credenciales de Enable Banking". Each user stores their own application ID and private key; the instance holds no aggregator credentials. Opt-in: a user who never sets credentials sees no behavior change.
- **S2** — The private key is stored encrypted (AES-GCM-256, random 12-byte IV per write, key from the Worker secret `BANK_CREDENTIALS_KEY`, `user_id` as additional authenticated data), never returned by any route, never logged. Without the secret, bank sync is off and the settings section says so. (Design: "Security".)
- **S3** — Several banks in one DQFinance account: "esto lo podemos hacer con varias cuentas (diferentes bancos) dentro de mi cuenta en dqfinance?" One credential per user, any number of bank connections, each with its own 180-day consent.
- **S4** — Choosing accounts: "a lo mejor solo queremos vincular una de las dos (en este caso solo quiero vincular en la app la cuenta hucha)". Only accounts mapped to a product are fetched; the settings page explains unlinking an account in the Enable Banking Control Panel for banks that share every account (Santander). Accounts are identified across reconnects by `identification_hash`.
- **S5** — Review inbox: synced movements are not booked until the user accepts them (decision: "Bandeja de revisión").
- **S6** — Transfers between own accounts are suggested as a pair, never paired silently (decision: "Sugerir emparejarlas").
- **S7** — First version covers accounts only, no cards (decision: "Solo cuentas, sin tarjetas").
- **S8** — Dedup: `transaction.external_id` = `entry_reference`, else `transaction_id`; a row with neither is not stored. Existing CSV/manual duplicate rules still apply.
- **S9** — Daily sync in the scheduled run, `BOOK` rows only, within the D1 query budget; expiry reminder before `valid_until`.
- **S10** — Project invariants hold: amounts as positive integer cents via `toCents`, every query filtered by `userId` from the session, balances computed (bank balance shown, never stored).
- **S11** — Where linking lives (decision: "En /accounts, con acceso desde Ajustes"): connecting a bank and mapping each bank account to a product happen in `/accounts`, where accounts are already grouped by bank; Settings → Bank sync keeps the credentials and links to `/accounts`.
- **S12** — Where review lives (decision: "Página \"Por revisar\""): a dedicated page with a pending count in the navigation and on the dashboard, reusing the CSV import preview.

## Tasks

| ID | Specs | Task | Route | Commit |
| --- | --- | --- | --- | --- |
| T1 | S1, S2, S10 | Encryption helper (`shared/`), `bank_credential` table + migration, credentials routes (put, status, delete), Settings → Bank sync section (app ID + `.pem` upload, presence only) | worker; high risk (security): verify pass (S1, S2, S10); native review approved and acknowledged (`review-d4130ac6bbd1ae17`) | `5006394` (table), `69bd6cf` (encryption + routes), `0e80a9c` (settings UI) |
| T2 | S3, S4, S10, S11 | Connect flow: `aspsps`, `auth`, callback with single-use `state`, `bank_connection`, `bank_account_link` (identity by `identification_hash`, IBAN last 4), link-to-product UI in `/accounts`; delete-credentials error feedback (T1 advisory) | worker; high risk: verify pass (S3, S4, S10, S11), render checked, native review `review-518691b709665304` approved after one correction | `2395d08` (tables), `79a29e0` (API), `dc25a74` (review correction), `3334e03` (web) |
| T2.1 | S2, S3, S10 | Callback and provider hardening from the T2 review advisories: log a route template instead of the concrete path (session id in logs, R1-001); write links before revoking the old consent and revoke the new session when a later step fails, guard `markFailed` (R3/R4 callback partial failure); a timeout on provider fetches (R4); delete-connection says when the bank revoke did not happen and logs a credential read failure (R4 silent revoke) | worker; high risk: verify pass, review `review-002cfb0d83d4f8d6` approved | `2a17db2` |
| T2.2 | S2, S10 | T2.1 review advisories: clear the new session id only when its revoke succeeded (R1-001); provider body reads inside the timeout/error mapping so a stalled body is a 502, not a 500 (R3-001) | worker | — |
| T3 | S8 | `transaction.external_id` + partial unique index; `importTransactions` accepts `externalId` | — | — |
| T4 | S5, S9 | Sync step in the scheduled run, `bank_sync_row`, row mapping, initial 90-day fetch when an account is first linked (moved from T2: it needs `bank_sync_row`); sync only the newest active connection per bank, so a failed retirement (T2.1 review R3-002) never fetches twice | — | — |
| T5 | S5, S6, S12 | Review inbox: accept, dismiss, transfer pairing | — | — |
| T6 | S9 | Expiry reminder push, delete flow, docs | — | — |

## Log

- **L1** (2026-12-08, user): "quiero explorar la opción de Enable Banking en mi instancia (en mi fork) con la posibilidad de que el usuario que lo quiera utilizar traiga sus propias credenciales de Enable Banking. NO tengo pensado distribuir esta aplicación a muchos usuarios, solo familia y gente de confianza"
- **L2** (user): "todo esto en un worktree aparte, por supuesto"
- **L3** (user decisions): review inbox; suggest transfer pairs; accounts only, no cards; design document first.
- **L4** (user): "esto lo podemos hacer con varias cuentas (diferentes bancos) dentro de mi cuenta en dqfinance?"
- **L5** (user): "a lo mejor solo queremos vincular una de las dos (en este caso solo quiero vincular en la app la cuenta hucha)"
- **L6** Validation with Openbank, CaixaBank and Banco Santander recorded in the design ("Validation results"); commits `e609141`..`f399796` on `docs/enable-banking-byo`.
- **L7** (user): "dale" — start implementation with T1.
- **L8** T1: full checks green (check-types; api 528/528, web 117/117 + vitest 9/9, scripts 8/8; build). Independent verify: S1, S2, S10 pass; advisory "malformed secret → 500" fixed test-first (secret not 32 bytes counts as absent, 503). Commit split in three so the native review fits its context budget (the generated migration snapshot exceeded it). Native review lineage `review-d4130ac6bbd1ae17` started with consent; the reliability reviewer (nan/deepseek-v4-flash) exhausted its output budget on reasoning and returned no verdict. Slots reoffered; pending a human decision on the reviewer model.
- **L9** (user): "hemos pensado/decidido a nivel de UI en la aplicación cómo vamos a implementar? no pido que lo hagas ahora, solo a grandes rasgos cuál sería la mejor solución o que me propongas varias"
- **L10** T1 native review: after the reviewer models were changed (risk: claude-opus-5-5, reliability: claude-sonnet-5-5), approved and acknowledged on tree `0e80a9c`. Advisory, non-blocking: (a) `bank-sync-section.tsx:126` delete has no error feedback (follow-up, fold into T2's settings work); (b) "schema not in candidate" is an artifact of the commit split: the schema and migration are in `5006394`, the review's base. Gotcha: `pnpm check-types` runs `tsr generate`, which rewrites `apps/web/src/routeTree.gen.ts` without its `Register` block; restore it before committing (an accidental copy slipped into the previous odd commit and was amended out).
- **L11** (user decisions): linking in `/accounts` with access from Settings; a dedicated "Por revisar" page. The initial 90-day fetch moves from T2 to T4, which creates `bank_sync_row`.
- **L12** T2 closed. Verify: S3, S4, S10, S11 pass. Render (local dev, own `.dev.vars`, test key) found D1 (BANK_CREDENTIALS_KEY never reaches local dev: `secrets.required` is the `.dev.vars` allowlist) and UI defects D2–D9, fixed test-first with the verify advisories (atomic state claim, callback always redirects, `failed` vs `expired`). Native review `review-518691b709665304` (risk, resilience, reliability) required one correction: `BANK_CREDENTIALS_KEY` in `secrets.required` made every deploy without it fail (breaks S1 opt-in); reverted, README explains local testing (`dc25a74`). Approved and acknowledged. Web commit `3334e03` assessed medium, review not due. Advisories → T2.1. Backups: `backup/enable-banking-byo-t2`, `-t2-wip`.
- **L13** Login 429 fixed apart on `fix/session-rate-limit` (`ac9eb02`, worktree `.worktrees/fix-session-rate-limit`): `/get-session` exempt from the Better Auth limiter, the gate treats only no session or 401 as signed out; verify pass, review `review-287e7da0fae223d9` approved (advisories: a high ceiling instead of no limit; a transport-failure test). Not merged.
- **L14** T2.1 committed `2a17db2` (bank-callback tests split into bank-reconnect.test.ts for the 5,000-token hook). Verify pass; one gap closed test-first: retiring the previous consent is best effort after the new one commits, so its failure never revokes the new session. Review `review-002cfb0d83d4f8d6` approved; advisories → T2.2 and T4.
