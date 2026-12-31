### Changed

- **Limits on what the app sends and keeps** (PR #298) — **Daniel Cózar** (`@dcozargrafia`):
  - A check of what falls due spends up to 20 seconds calling your webhooks, with 100 calls at most, and up to 20 more sending notifications. What is left goes out in the next check. A webhook that fails is not called again until then.
  - The check the app makes when you open it calls your webhooks up to five times an hour.
  - A notification service that answers with a redirect counts as a failed delivery.
  - A guest of the demo keeps up to 5 files, 10 MB in all, and they are deleted with the guest. The demo opens up to 20 times an hour from the same address.
  - The daily run sends nothing and syncs no bank for a banned user, and goes on where it was when the ban ends.
  - The administrator role covers what the administration page offers: listing people, changing their role and banning them.
