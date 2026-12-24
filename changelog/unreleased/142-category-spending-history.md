### Added

- **Spending shows what is normal in each category** (PR #147, #142) — **Daniel Cózar** (`@dcozargrafia`):
  - `/spending` is now one bar chart above one table per currency: the current month so far, the average of the complete months before it, and each of those months. A selector chooses 3, 6 or 12.
  - Choosing a category shows it in the chart; choosing an amount opens its movements of that month. The choices stay in the link.
  - A category with no spending this month no longer disappears. A month without spending counts as zero in the average, and the months before the first expense do not count.
  - The new MCP tool `spending_history` gives an assistant the same figures.

### Changed

- **The monthly summary notification opens `/spending`** (PR #147, #142) — **Daniel Cózar** (`@dcozargrafia`): the page no longer moves month by month, and the month summed up is its last complete one.
