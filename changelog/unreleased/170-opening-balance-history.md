### Fixed

- **The history of a new account works back from its opening balance** (PR #201, #170) — **Daniel Cózar** (`@dcozargrafia`):
  - An account opened today and then given older movements showed a past that started from 0 and jumped on the day it was opened. The net worth chart, the account's own chart and `get_balance_history` now show what it held before, worked back from the balance you gave. Today's balance and later adjustments do not change.
  - The same goes for an account opened blank, synced with its bank or given a statement, and only then adjusted to its real balance.
  - It applies to balances given from this version on; an account that already has one keeps its history as it was.
