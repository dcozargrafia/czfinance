### Fixed

- **A browser stops receiving the previous account's notifications** (PR #128, #126) — **Daniel Cózar** (`@dcozargrafia`):
  - Signing out turns off that browser's notifications for the account, so the next person on the device sees none of its bills, reminders or monthly summary. Whoever signs in next can turn notifications on there instead of being told the browser belongs to another account, also when the previous session expired without signing out.
