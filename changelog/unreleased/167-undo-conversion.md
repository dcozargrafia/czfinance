### Fixed

- **Undoing a converted transfer always brings the movement back** (PR #PRNUM, #167) — **Daniel Cózar** (`@dcozargrafia`):
  - After merging its category, the movement returns in the category it was merged into. After deleting it, in "Other expenses" or "Other income", and the message says so. Both used to fail every time.
  - After deleting its recurring expense or recurring transfer, it returns without that link instead of failing.
  - A movement that came from the bank returns linked to its inbox row, so category suggestions keep learning from it.
