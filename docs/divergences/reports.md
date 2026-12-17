# Divergences — Reports, categories and excluded movements (D13–D15)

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
