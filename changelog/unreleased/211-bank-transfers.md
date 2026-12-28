### Fixed

- **Deleting a transfer made from a bank movement no longer loses the bank's charge** (PR #219, #211) — **Daniel Cózar** (`@dcozargrafia`):
  - The charge goes back to the inbox, both of them when the transfer joined two movements. One you do not want is dismissed there and never comes back.
  - The question before deleting says where the charges go, also when their bank is no longer connected and they go nowhere. `delete_transfer` does the same over MCP, and `list_transfers` says it beforehand in `bankCharges`.
