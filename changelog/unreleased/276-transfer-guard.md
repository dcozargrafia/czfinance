### Fixed

- **Transfers can be edited and conversions undone again** (PR #278, #276) — **Daniel Cózar** (`@dcozargrafia`):
  - Changing the amount or the accounts of a transfer, or undoing one converted from movements, failed with an error and changed nothing since v0.18.0. Both work again, in the app and for your AI agents, and a closed account still refuses them.

### Development

- **The test database refuses what D1 refuses in a compound `SELECT`** (PR #278, #276) — **Daniel Cózar** (`@dcozargrafia`):
  - D1 takes at most 5 terms joined by `UNION`, `INTERSECT` or `EXCEPT`, and `node:sqlite` 500, so a query over the limit passed every test. `test/fake-d1.ts` now fails it.
