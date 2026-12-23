### Fixed

- **No trace of the previous account after switching accounts** (PR #127, #125) — **Daniel Cózar** (`@dcozargrafia`):
  - Signing out and then in with another account in the same tab no longer shows the first account's balances, movements or settings for a moment. Signing out empties what the app had loaded, and a session that ended another way (it expired, or changed in another tab) is caught before the next screen opens.
