# Divergences — Bank sync (D6)

Index and rules: [fork.md](../fork.md). How to refresh, send back upstream and keep merges cheap: [fork-workflow.md](../fork-workflow.md).

## D6

| How | Detail |
| --- | --- |
| What | Bank sync with each user's own Enable Banking credentials; the first fetch of a mapped account is handed to the Worker's `waitUntil` and logs its start and its outcome, so a reload mid-fetch no longer loses it silently; a mapped account can also be synced on demand (`POST /api/bank-sync/links/:id/sync`) with the PSU headers its bank declares in `GET /aspsps`, so the fetches a user starts spend the attended quota while the daily sync sends none, and the provider's 422 and 429 have their own messages |
| Files | `apps/api/src/features/bank-sync/`, `apps/web/src/features/bank-sync/`, migrations `0021`–`0025` with their snapshots and journal, `apps/api/src/shared/aes-gcm.ts` and its test, `apps/api/src/shared/log.ts` (the `info` level), `transaction.external_id`, `bank_connection.reminded_for`, the i18n keys, and, under `apps/api/src/`, the places the feature reaches into: `app-env.ts`, `db.ts`, `index.ts`, `shared/errors.ts`, `demo/move-guest-data.ts`, `push/` (the consent reminder and `deliverPush`), `scheduled/`, `transactions/`, `test/` (`app.ts`, `bank-sync-provider.ts`, `push-provider.ts`, `feature-boundaries.test.ts`, `http-wiring.test.ts`), and, under `apps/web/src/`, `features/accounts/`, `features/settings/`, `features/balances/overview-page.tsx`, `routeTree.gen.ts`, `routes/_app/accounts.tsx`, `routes/_app/inbox.tsx`, `server.ts`, `shared/invalidation.ts`, `shared/navigation.ts`, `shared/query-keys.ts`, `shared/ui/app-sidebar.tsx`, `features/boundaries.test.ts` and the bank-sync tests; plus `GLOSSARY.md`, `wrangler.jsonc`, `docs/architecture.md`, `docs/screens.md`, `docs/plans/2026-10-18-finance-domain-design.md`, `docs/plans/2026-12-08-enable-banking-byo-design.md`, `odd/tasks/enable-banking-byo.md` |
| Our commits | `feat/enable-banking-byo` (PR #10), plus the D1-limit hotfix `71ef77c` (PR #13) |
| Why | European open banking is what this instance needs (PSD2); upstream targets Colombia, where open finance is still being phased in by the regulator. 107 of the 159 files are this feature |
| Upstream | **Keep local for now.** The parts worth proposing later are the credential storage (AES-GCM with the user id as AAD) and the authorization callback; the rest depends on European regulation upstream has no use for |
