### Fixed

- **The calendar's Spent matches the overview and Spending** (PR #193, #168) — **Daniel Cózar** (`@dcozargrafia`):
  - A purchase in installments counts only the month's share, in the month it was made and in each one that still pays for it. A day still shows the whole purchase, and a month with installments says so under the figures.
  - Over MCP, `summarize_transactions` and `get_calendar` now say that they count whole purchases, and point to `spending_by_category` for what a month spent.
