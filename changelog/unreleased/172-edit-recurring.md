### Added

- **Recurring expenses, recurring transfers, expected incomes and transfers can be edited** (PR #214, #172) — **Daniel Cózar** (`@dcozargrafia`):
  - "Edit" opens the filled form in `/recurring`, in `/transfers` and in the costs of each account. Past movements keep their amount and their link.
  - Moving the next due date moves the later ones with it, and the reminder follows. A date already paid or skipped is refused, so nothing is asked for twice.
  - Assistants get `update_recurring`, `update_recurring_transfer` and `update_expected_income`.

### Fixed

- **`/recurring` fits on a phone** (PR #214, #172) — **Daniel Cózar** (`@dcozargrafia`): the actions of each row have their own line, so "Delete" is no longer cut and the page does not scroll sideways.
- **A transfer that arrived at once moves whole to its new date** (PR #214, #172) — **Daniel Cózar** (`@dcozargrafia`): moving it earlier left it days in transit, and moving it later was refused.
