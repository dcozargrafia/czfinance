### Added

- **The app asks what happened to an expected income** (PR #PRNUM, #247) — **Daniel Cózar** (`@dcozargrafia`):
  - When its day comes, it waits in To confirm, on the overview and in Recurring: It arrived, or Not coming. Both can be undone.
  - An income you record, import or accept from the bank that is clearly an expected one settles it by itself, and the app says so with an Undo.
  - Assistants can do the same through MCP, and see which incomes are late.

### Changed

- **The forecast always covers the next 30 days** (PR #PRNUM, #249) — **Daniel Cózar** (`@dcozargrafia`):
  - Its title and its text say the dates it covers, and the calendar shows it only under a month it reaches.
  - A line under the chart names what it leaves out: a card payment whose amount is not known yet, or an income that is late.

### Fixed

- **An expected income is no longer counted twice when it arrives early, nor lost when it is late** (PR #PRNUM, #247) — **Daniel Cózar** (`@dcozargrafia`).
- **A movement recorded with a future date now moves the forecast**, once, on its day (PR #PRNUM, #249) — **Daniel Cózar** (`@dcozargrafia`).
