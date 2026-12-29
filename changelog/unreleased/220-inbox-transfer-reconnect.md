### Fixed

- **A charge booked as a transfer from the inbox is not offered again after reconnecting its bank** (PR #223, #220) — **Daniel Cózar** (`@dcozargrafia`):
  - It comes back already inside its transfer, so the money counts once and Undo works again. It covers a single charge, a pair and a half that arrived later.
  - While the bank is disconnected the transfer can only be deleted, and the question says the charge does not go back to the inbox. It waits there if the bank is connected again.
  - Undoing a pair with one of its two banks disconnected asks first, because only the other half goes back to the inbox.
  - Transfers whose bank was already disconnected before this version stay as they were.
