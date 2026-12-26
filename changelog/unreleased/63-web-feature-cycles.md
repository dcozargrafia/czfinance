### Development

- **The web's features no longer import each other in a cycle** (PR #162, #63) — **Daniel Cózar** (`@dcozargrafia`):
  - The accounts page moved to `balances/`, the new pocket page to `transfers/`, and the balance queries to `accounts/`. No screen or URL changes.
  - `boundaries.test.ts` has no allowed cycles left, and it now fails on an import that goes back along a documented exception.
