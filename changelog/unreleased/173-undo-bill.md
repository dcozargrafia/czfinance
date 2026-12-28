### Added

- **Undo a recurring payment confirmed or skipped by mistake** (PR #209, #173) — **Daniel Cózar** (`@dcozargrafia`):
  - Confirming or skipping a recurring expense or transfer shows a notice with an Undo button for 10 seconds.
  - Deleting the movement or the transfer of a confirmation makes it pending again on its original date, and the dialog says so first. A bank charge accepted from the inbox goes back there.
  - The last skip can also be undone later, from its row in Recurring, until the next date is confirmed or skipped.
  - Movements recorded before this version do not know which date they paid, so deleting one does not bring it back.
