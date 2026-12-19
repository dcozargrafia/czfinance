### Changed

- **At most five push devices per account** (PR #107, #76) — **Daniel Cózar** (`@dcozargrafia`):
  - Turning on notifications in a sixth browser removes the oldest one, so every push and the daily reminders call a bounded number of devices. To get notifications again in a removed browser, turn them off and on in its settings.
