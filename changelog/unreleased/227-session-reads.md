### Changed

- **Faster screens: two database reads fewer on every request** (PR #236, #227) — **Daniel Cózar** (`@dcozargrafia`):
  - Checking who is signed in no longer loads the OAuth server that AI agents use, so each request to the API makes two reads before its own instead of four, and so does the session check of every navigation.
