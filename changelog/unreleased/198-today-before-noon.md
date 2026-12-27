### Fixed

- **A transfer made in the morning counts at once** (PR #200, #198) — **Daniel Cózar** (`@dcozargrafia`):
  - On the web, a transfer dated today was stored at 12:00, so before noon neither balance changed. It now takes the current time, like a new movement.
  - Moving an existing movement to today works the same way: its amount no longer leaves the balance until noon.
  - A transfer sent in the morning as still on its way can be marked as received before noon; it was refused.
