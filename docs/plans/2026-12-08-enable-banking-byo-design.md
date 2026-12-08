# Bank sync with Enable Banking (bring your own credentials)

Each user who wants it connects their own European bank accounts through **their own** Enable Banking application. The instance holds no aggregator credentials of its own. Synced movements land in a review inbox; nothing is booked until the user accepts it. This is a fork feature for a small, trusted group of users, not an upstream proposal.

Status: design, no code. Research behind it: Engram `dqfinance/bank-sync-research` (2026-12-08).

## Why Enable Banking, and why per user

- GoCardless Bank Account Data (Nordigen) takes no new customers since mid-2025. Tink, TrueLayer, Yapily, Salt Edge and Plaid (EU) need a business contract.
- Enable Banking's restricted mode is free and needs no company: register a production application, then "Activate by linking accounts" ([linked accounts](https://enablebanking.com/docs/api/linked-accounts/), checked 2026-12-08).
- Its [Terms of Service](https://enablebanking.com/terms/) (last updated 2026-01-09, "Restriction of Use") limit restricted production use to "Linked Accounts", "for the personal use of private individuals", and exclude "accessing account information that does not belong to the Control Panel user". So one application cannot serve several people: **each user brings their own application**.
- Open point, stated as such: the same terms forbid making the API "accessible to any third party". A user who uploads their key gives the instance operator technical access to it. Acceptable for family and trusted users who know this; not legal advice. The settings page says it in plain words before the upload.
- Colombian banks are not covered. Nothing here changes CSV import or the MCP.

## Flow

1. **Credentials.** In Settings → Bank sync the user pastes their Enable Banking application ID and uploads the application's private key (`.pem`). Their application must whitelist `https://<instance>/api/bank-sync/callback` as a redirect URL. The key is encrypted before it is stored and is never returned by any route; the UI only shows that a key is present.
2. **Connect a bank.** The user picks a bank (`GET /aspsps`, country filter). The API calls `POST /auth` with `access.valid_until` = now + the bank's `maximum_consent_validity` (180 days for most banks), a random `state` stored with the user, and the callback URL, then redirects the user to the returned URL.
3. **Callback.** The API checks `state` against the session's user, calls `POST /sessions` with `code`, and stores the `session_id`, the bank, `valid_until`, and the returned accounts. Some account details are returned only once, so they are stored now.
4. **Link accounts.** The user maps each bank account to one of their products (a source of type `product`, same currency). Unmapped accounts are never fetched. Some banks share every account with no choice at consent (Santander), so leaving an account out takes two steps the settings page explains: unlink it in the Enable Banking Control Panel, so its data never reaches the API (needed for a joint account whose co-holder has not agreed), and leave it unmapped here. The first fetch of a newly linked account (the last 90 days) runs in that request, with the user present, not in the cron.
5. **Daily sync.** The scheduled run fetches `GET /accounts/{id}/transactions` with `date_from` = the link's last synced day minus an overlap of 5 days, following `continuation_key`, and keeps only `status = BOOK`. New rows go to the inbox.
6. **Review.** The inbox lists pending rows per link. The user accepts, dismisses, or accepts a suggested transfer pair. Accepted rows are booked through the existing import path.
7. **Expiry.** Before `valid_until` the user gets a reminder and reconnects (back to step 2). An expired or revoked session marks the connection `expired` and the sync skips it.

API auth: every request carries a JWT signed RS256 with the user's key, `kid` = application ID, `iss` `enablebanking.com`, `aud` `api.enablebanking.com`, `exp` ≤ 1 hour ([quick start](https://enablebanking.com/docs/api/quick-start/)). The Worker signs it with WebCrypto; no dependency.

Spanish banks on Redsys allow one active authentication session per user per TPP; a new one invalidates the previous token ([Spain specifics](https://enablebanking.com/docs/markets/es/)). With one application per user this only means: reconnecting replaces the old session.

## Data model

New feature `features/bank-sync/`. All tables carry `user_id` and every query filters by it.

| Table | Columns | Notes |
| --- | --- | --- |
| `bank_credential` | `user_id` (pk), `app_id`, `key_ciphertext`, `key_iv`, `created_at` | One per user. Ciphertext only. |
| `bank_connection` | `id`, `user_id`, `aspsp_name`, `aspsp_country`, `session_id`, `valid_until`, `status` (`pending` \| `active` \| `expired`), `auth_state`, `reminded_for`, `created_at` | `auth_state` lives only between steps 2 and 3. `reminded_for` is the `valid_until` already announced, so a reminder goes out once. |
| `bank_account_link` | `id`, `user_id`, `connection_id`, `identification_hash`, `eb_account_uid`, `display_name`, `currency`, `product_id?`, `synced_through?` | Unique `(user_id, identification_hash)`. `eb_account_uid` belongs to one session and changes on every reconnect; `identification_hash` is stable across sessions, so a reconnect updates `connection_id` and `eb_account_uid` and keeps the product mapping. `product_id` null = not linked. `synced_through` is the last booked day fetched. |
| `bank_sync_row` | `id`, `user_id`, `link_id`, `external_id`, `type`, `amount_cents`, `booked_on`, `title?`, `description?`, `status` (`pending` \| `accepted` \| `dismissed`), `transaction_id?`, `pair_row_id?` | Unique `(user_id, link_id, external_id)`: a fetched row is stored once, even if dismissed. |
| `transaction` | + `external_id?` | Partial unique index `(user_id, external_id) where external_id is not null`. Additive migration. |

The four new tables are added to `guestOwnedTables` so they leave with their user.

**Mapping a bank row:** `credit_debit_indicator` `CRDT` → `income`, `DBIT` → `expense`; `transaction_amount.amount` (a decimal string) → `toCents`, always positive; `booking_date` → `booked_on`; `remittance_information` (joined) → title, creditor or debtor name → description when present. `external_id` = `entry_reference`, else `transaction_id`. A row with neither is not stored and is reported in the sync log: a hash of day, amount and text cannot tell apart the same-day, same-amount movements real accounts have (7 such pairs in 90 days of one account). A row whose currency differs from the link's is not stored and is reported in the sync log.

**Balances stay computed (D1).** The bank's reported balance is shown next to the computed one on the link; a difference is the user's decision, booked as a `balance_adjustment` (D2) through the existing route.

## Review inbox

- Accepting rows calls `importTransactions` with the link's product as source, `dryRun` first so the existing duplicate rules (`duplicate.ts`) flag rows already entered by hand or by CSV. `importTransactions` gains an optional `externalId` per row, written to `transaction.external_id`; a row whose `external_id` already exists is a duplicate before any fingerprint check.
- Rows the fingerprint marks `duplicate` are shown as such and default to dismiss; `possibleDuplicate` rows are shown with the matching movement.
- Category: the user may set one per row; else the system `other_expense` / `other_income`.

## Transfers between own accounts (D3)

A transfer between two linked accounts arrives as an expense on one and an income on the other. Booking both would count a transfer as spending and income, which D3 forbids.

The inbox **suggests a pair** when two pending rows of the same user are on different links, opposite types, same amount in cents, same currency, and booked within one day of each other. Accepting the pair creates one transfer through the transfers use case and marks both rows `accepted` with `pair_row_id`. The user can split the suggestion and treat them as separate rows. Rows are never paired silently. Cross-currency transfers are not suggested.

## Security

- **Key encryption.** AES-GCM-256 with a random 12-byte IV per write, key from a Worker secret `BANK_CREDENTIALS_KEY` (32 random bytes, base64), `user_id` as additional authenticated data so a ciphertext cannot be moved to another user. No precedent exists in the repo (webhook secrets are plaintext); this is new code in `shared/` with its own tests. Without the secret, bank sync is off and the settings section says so (same pattern as `emailSenderFrom`).
- **State.** `state` is random, single use, bound to the user, and expires after 15 minutes. The callback requires a session and rejects a `state` of another user.
- **Never logged:** the key, the JWT, `session_id`, account numbers. Errors log the Enable Banking status code and error name only.
- **Delete.** Removing the credentials deletes the connections, links and pending rows, and calls `DELETE /sessions/{id}` best effort. Booked transactions stay; they are the user's ledger.
- Credential storage is a high-risk change (security): its unit gets independent verification and review.

## Scheduled run

The daily run (`run-scheduled.ts`, cron `17 13 * * *`) gains a bank-sync step after the bill reminders, with its own try/catch per user. It shares the 50-query D1 budget: the step takes a bounded batch of active links, rotated daily like the reminders. Each link costs one JWT signature (CPU, no query), one or more `fetch` calls, and one batched insert. Expiry reminders (7 days before `valid_until`) use Web Push with a new `PushKind` `bank_consent_expiring` and its message keys.

Not verified: the subrequest limit per invocation on the current Cloudflare plan, and whether one daily fetch per account stays inside every bank's limit for access without the user present (PSD2 RTS art. 36(5), four per day). One sync a day is designed to stay well below it.

## First version: scope

In: one credential per user, any number of connections, current and savings accounts linked to products, daily sync, review inbox with transfer pairing, expiry reminder, delete.

Out: credit cards (whether the user's banks expose them over PSD2 is unknown), pending (`PDNG`) rows, a manual "sync now" button (it spends the bank's daily allowance), MCP tools for the inbox, non-EUR edge cases beyond rejecting a currency mismatch.

## Work units

| # | Unit | Risk |
| --- | --- | --- |
| T1 | Encryption helper + `bank_credential` + credentials routes and settings section | Security (item 2): own commit, verification, review |
| T2 | Connect flow: `aspsps`, `auth`, callback, `bank_connection`, `bank_account_link`, link-to-product UI | Security (state, callback) |
| T3 | `transaction.external_id` migration + `importTransactions` `externalId` | Data model (additive) |
| T4 | Sync step in the scheduled run + `bank_sync_row` + row mapping | — |
| T5 | Review inbox: accept, dismiss, transfer pairing | — |
| T6 | Expiry reminder push, delete flow, docs (`docs/architecture.md`, GLOSSARY) | — |

## Validation results (Openbank, CaixaBank and Banco Santander, 2026-12-08)

One restricted production application with linked current accounts at three banks: three at Openbank, one at CaixaBank, one at Banco Santander (`CACC`, EUR). 90 days fetched with a throwaway probe that printed only field presence and counts. Both banks return the same shape; differences are noted per row.

| Question | Result |
| --- | --- |
| Consent validity | `valid_until` 180 days after authorisation; session status `AUTHORIZED` |
| Account identity | Every account has `uid`, `identification_hash`, `currency`, `cash_account_type`; `product` on one of three |
| Movement id | `entry_reference` on every row, all distinct (Openbank 280/280, CaixaBank 23/23, Santander 3/3); `transaction_id` never present |
| Status | Only `BOOK` returned, without filtering |
| Text | `remittance_information` on every row; creditor or debtor name rarely (Openbank 32/280, CaixaBank 4/23); no `bank_transaction_code` |
| Dates | `booking_date` and `value_date` always; `transaction_date` never |
| Amounts | Decimal strings, all EUR. Openbank and CaixaBank send two decimals; Santander sends one (`999.9`). Parse with `Number`, validate with `moneyAmount`, convert with `toCents`; never assume two decimals |
| Same day, amount and direction | 7 collisions in 278 rows of the main account |
| Paging | About 25 rows per page: 278 rows took 12 pages |
| Balances | `CLBD` at all three; CaixaBank also `FWAV`, Santander also `OPBD`. The comparison with the computed balance uses `CLBD` |
| Account name | Santander's `name` is the holder's name, not the account's. The link screen shows bank + last 4 of the IBAN and the user names the link |
| Choosing accounts | Santander's consent screen offers no account choice: it shares every account of the user. Unlinking an account in the Control Panel removes it from the session (the session returned 1 of 2 accounts) |

Still open:

- Whether `entry_reference` stays the same for a movement across sessions (check after the first reconnect, before relying on it for the old rows).
- The Cloudflare subrequest limit for the instance's plan.
- Other banks: each new bank repeats this probe before linking. A second bank needs its accounts linked in the Enable Banking Control Panel first, or the session returns no accounts.
