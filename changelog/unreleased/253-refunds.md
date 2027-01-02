### Added

- **Refunds lower what you spent** (PR #323, #253) — **Daniel Cózar** (`@dcozargrafia`):
  - Mark an income as a refund and choose the category of the purchase: in a movement, in the bank inbox and in the import of a statement. The app never marks one by itself.
  - It lowers the spending and the budget of that category in the month it arrives, and is not income. Overview, Spending, Calendar, the monthly summary and your AI assistant give the same figure; balances and card debts do not change.
  - The "Expense" filter of Movements shows refunds too, with their own badge. A month with more back than spent shows below zero, also in the chart.

### Fixed

- **A movement opens with nothing chosen** (PR #323, #255) — **Daniel Cózar** (`@dcozargrafia`):
  - The keyboard focus started on Delete, so pressing Enter twice on a movement asked to delete it.
