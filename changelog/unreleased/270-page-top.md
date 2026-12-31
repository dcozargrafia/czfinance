### Fixed

- **A page opened from a link starts at its top** (PR #273, #270) — **Daniel Cózar** (`@dcozargrafia`):
  - Before, it opened at the height of the page you came from, with its title and filters out of sight.
  - Going back, or reloading, returns to where you were, also when the data takes a while.
  - Changing a filter of Movements keeps the page still: the list before stays, dimmed, until the new one comes.
  - On a phone, tapping a day of the calendar brings its detail into view again.
