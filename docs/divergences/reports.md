# Divergences — Reports, categories and excluded movements (D13–D15, D22, D25)

Index and rules: [fork.md](../fork.md). How to refresh, send back upstream and keep merges cheap: [fork-workflow.md](../fork-workflow.md).

## D13

| How | Detail |
| --- | --- |
| What | Spending by category for one calendar month: `/spending`, a bar per category in each currency with its change against the month before, a row linking to the filtered movements; backed by `GET /api/spending/by-category` and the read-only MCP tool `spending_by_category` |
| Files | `apps/api/src/features/spending/`, `apps/web/src/features/spending/`, `routes/_app/spending.tsx`, `categoryId` in `routes/_app/transactions.tsx`, `shared/navigation.ts`, both i18n catalogs |
| Our commits | `feat/category-spending` |
| Why | No view showed where a month's expenses went across every category; installments count their monthly share, as in budgets |
| Upstream | **Candidate.** Not checked against upstream yet |

## D14

| How | Detail |
| --- | --- |
| What | Bank inbox categories: the inbox learns a category per pending movement from accepted bank movements of the same counterparty (normalized name, else the concept without digits; most used, most recent on a tie; same kind; never a system category), shows it preselected and marked "Suggested", lets the user change it per row or assign one category to the ticked rows by kind, and `POST /api/bank-sync/inbox/accept` takes optional `categoryIds` checked for ownership and kind before booking anything |
| Files | `apps/api/src/features/bank-sync/suggest-category.ts`, `get-inbox.ts`, `accept-rows.ts`, `bank-inbox-categories.test.ts`, `bank-inbox.test.ts`, `apps/web/src/features/bank-sync/inbox-page.tsx`, `inbox-api.ts`, `inbox-categories.test.tsx`, `apps/web/src/features/categories/category-select.tsx`, both i18n catalogs, `docs/features.md`, `docs/screens.md` |
| Our commits | `feat/bank-inbox-categories` (`6322ebf`, `5c3f5fa`, `1edc2f8` and this branch's web and docs commits) |
| Why | The user can categorize bank-synced movements before accepting them instead of booking everything to "Other" and recategorizing later, and the system guesses from the user's own history with no AI |
| Upstream | **Candidate.** Not checked against `upstream/develop` yet |

## D15

| How | Detail |
| --- | --- |
| What | A movement marked "No cuenta" keeps its balance; no income or expense figure counts it |
| Files | `transaction.excluded` (migration 0029); files: `odd/tasks/exclude-transactions.md` |
| Our commits | this branch |
| Why | Refunds and money paid for others inflated reports; D10 cannot convert them |
| Upstream | **Candidate, later.** Unchecked |

## D22

| How | Detail |
| --- | --- |
| What | Contacts learned like categories: `keyOf`, `normalize` and the tally move to `transactions/suggest-key.ts` and `suggest-contact.ts` proposes a contact per pending row from the recorded movements that carry one (`suggestedCounterpartyId` in `GET /inbox`, none for transfer legs or unmapped accounts); `POST /inbox/accept` takes optional `counterpartyIds` and the import rows an optional `counterpartyId`, each refused as `counterparty_not_found` unless it is the session user's; the import dry run returns the learned `suggestedCounterpartyId` per row, so the CSV preview preselects it. Both screens pick a contact per row and in bulk, and a row nothing matches offers to create the contact it names as a business (reusing a contact with the same normalized name); the server never creates a contact on its own |
| Files | `apps/api/src/features/transactions/suggest-key.ts`, `suggest-contact.ts`, `import-transactions.ts`, `apps/api/src/features/bank-sync/suggest-category.ts`, `get-inbox.ts`, `accept-rows.ts`, their tests; `apps/web/src/features/counterparties/contact-pick.ts`, `counterparty-select.tsx`, `apps/web/src/features/bank-sync/inbox-contacts.tsx`, `inbox-categories.tsx`, `inbox-page.tsx`, `apps/web/src/features/transactions/import-contacts.tsx`, `import-page.tsx`, their tests; both i18n catalogs, `docs/features.md`, `docs/screens.md` |
| Our commits | `feat/79-inbox-contacts` (`509f01a`, `f085e16`, `19c0295` and the docs commit) |
| Why | The contact of a bank movement had to be created and chosen by hand on every row; the inbox and the import preview now guess it from the user's own history with no AI, and creating a missing one is a click instead of leaving the screen |
| Upstream | **Candidate.** Not checked against `upstream/develop` yet |

## D25

| How | Detail |
| --- | --- |
| What | A web push once when an expense makes its category budget cross 80% (close) or 100% (over) of the month. Checked on write — creating or updating a movement (the PATCH route and the `update_transaction` MCP tool now carry push effects too), the CSV/statement import, the bank inbox accept (which books through the import) and confirming a recurring expense — after the response via `waitUntil`, never in the cron. Each threshold is announced once per budget and user month, stamped in the new nullable `budget` columns `notified_80_for` and `notified_100_for` (`YYYY-MM`, migration 0031, additive); the claim is one conditional UPDATE, so two writes racing on the same budget announce it once, and a bulk import checks once for all its categories. An expense that jumps past 100% claims both stamps and sends only the 100% push; spending dropping back below a threshold in the same month announces nothing again, and changing the limit does not reset the stamps. A movement marked "No cuenta" (D15) never counts. The devices are read before anything is claimed, so a user with no push subscription keeps the month open and the next expense alerts once notifications are enabled; a push that fails is logged and never fails the write. Copy: es "Presupuesto de {category} al 80 %" / "Presupuesto de {category} superado", en "{category} budget at 80%" / "{category} budget used up". No UI or settings change. The month's spending leaves `listBudgets` for `budget-spending.ts` (`spentThisMonth`), which budgets and the alert share |
| Files | `apps/api/migrations/0031_sparkling_doctor_spectrum.sql` (and its snapshot), `apps/api/src/features/budgets/budget-alerts.ts`, `budget-spending.ts`, `budget.schema.ts`, `list-budgets.ts`, their tests, `apps/api/src/features/push/send-push.ts` (`alertBudgets` and `PushEffects.checkBudgets`), `push-copy.ts`, `apps/api/src/features/transactions/create-transaction.ts`, `update-transaction.ts`, `import-transactions.ts`, `transactions.routes.ts`, `transactions.tools.ts`, `apps/api/src/features/recurring-expenses/confirm-recurring-expense.ts`, their tests, both i18n catalogs, `docs/features.md` |
| Our commits | `feat/57-budget-alerts` (`fc28f5b`, `a373466` and the docs commit) |
| Why | Issue #57: a user with notifications on heard that a movement happened, never that a category was close to or past its limit for the month |
| Upstream | **Candidate.** Checked on 2026-12-18 against `upstream/develop` at `b342114`: its `budgets/` has no alert file and its `push-copy.ts` has no budget kind, so the alert rests only on upstream's budgets and push. The spend query leaves out `transaction.excluded`, which upstream has only with D15 |
