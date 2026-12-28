### Fixed

- **A recurring expense and its bank charge are one expense** (PR #205, #171) — **Daniel Cózar** (`@dcozargrafia`):
  - The import and the inbox say when a charge may be a recurring expense, and let you choose: it pays the one that waits, it is the one you already recorded, or it is another expense. A line by the button counts them before you accept.
  - Paying one moves it to its next date, so the forecast stops subtracting it. Joining one already recorded keeps your title and category and takes the bank's amount and day.
