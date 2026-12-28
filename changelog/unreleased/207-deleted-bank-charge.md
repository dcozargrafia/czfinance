### Fixed

- **Deleting a movement no longer loses the bank's charge** (PR #000, #207) — **Daniel Cózar** (`@dcozargrafia`):
  - The charge of any movement accepted from the inbox goes back there when the movement is deleted, on the web and over MCP. Before, only the ones that paid a recurring expense did.
  - A charge you do not want is dismissed in the inbox, and no later sync brings it back.
  - The question before deleting says where the charge goes, also when its bank is no longer connected and it goes nowhere.
