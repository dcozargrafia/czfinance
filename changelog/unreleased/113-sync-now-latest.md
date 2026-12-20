### Fixed

- **"Sync now" tells what it brought, and what the bank has not confirmed yet** (PR #114, #113) — **Daniel Cózar** (`@dcozargrafia`):
  - The toast counts only the movements new to the inbox, not every one the bank sent again.
  - A booked movement the bank sends without an id yet (Santander does this for the current day's movements until it assigns them one, usually by the next day) is not stored, and the toast now says it arrives in a later sync.
  - A sync that found no live consent shows an error instead of "nothing new".
