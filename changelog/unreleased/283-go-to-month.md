### Added

- **Go to a month in Movements** (PR #290, #283) — **Daniel Cózar** (`@dcozargrafia`):
  - A button above the list opens the months since the first movement. Choosing one shows that month and what came before it, with the search and the other filters still on, and "See more" goes on from there.
  - The row says that newer movements are left out, and "See the newest" brings them back.

### Fixed

- **Back between two lists of Movements returns to the place after a reload** (PR #290, #283) — **Daniel Cózar** (`@dcozargrafia`):
  - It stopped halfway when the list it returned to had to be read again.
