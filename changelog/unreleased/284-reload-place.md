### Fixed

- **A reload after "See more" keeps the place** (PR #287, #284) — **Daniel Cózar** (`@dcozargrafia`):
  - Movements and Transfers read again as many rows as were loaded, up to 2,000, and return to where the page was left. Before, they came back with the first 100 rows, at the end of them.
  - Reloading again while the list still loads no longer loses the place either.
