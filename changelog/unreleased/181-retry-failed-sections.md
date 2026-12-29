### Added

- **A failed section can be asked for again** (PR #230, #181) — **Daniel Cózar** (`@dcozargrafia`):
  - Every section that does not load shows its error with a small "Try again" button, which reloads only what failed. The rest of the page stays as it is.
  - A read that gets no answer ends with that same error after 15 seconds, instead of loading forever. Saving something has no such limit, so nothing is recorded twice.
  - When a refresh fails, the data already on screen stays, with the error beside it.
  - The texts are shorter: no answer says "No answer. Check your connection.", with no server address, and a failure with no explanation says "Could not load." beside its button.

### Fixed

- **A failed read no longer looks like an empty section** (PR #230, #181) — **Daniel Cózar** (`@dcozargrafia`):
  - `/recurring` said there was nothing to confirm next to the error, settings said there were no categories, the calendar said a day was empty, `/accounts` asked for bank credentials that may exist, and a debit card's page said the card did not exist.
  - "Try again" on a page that did not load now repeats the session check when that is what failed; before, it only drew the same error again. Its text is always in the app's language.
  - An error that trying again cannot change (not found, not allowed) shows at once instead of being asked for twice.
