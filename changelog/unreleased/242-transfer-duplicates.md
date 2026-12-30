### Fixed

- **A transfer already recorded and its bank charge no longer count twice** (PR #264, #242) — **Daniel Cózar** (`@dcozargrafia`):
  - The import preview and the inbox say when a row is one side of a transfer you recorded. Leave it picked and no movement is added; pick "Another movement" when it is a different one.
  - Importing a statement again recognises the movements that became a transfer.
  - Recording by hand the transfer of a recurring one settles its due date, and the message says which. Deleting the transfer opens the date again.
- **A credit card's payment can be a transfer** (PR #264, #244) — **Daniel Cózar** (`@dcozargrafia`):
  - The "payment received" of the card and the charge of the account become one transfer, from the import, the inbox or Movements, so it counts neither as income nor as spending. Undo puts both back.
  - A payment in another currency than the card's debt works from Movements, by merging both.
  - A purchase with a card still cannot become a transfer, and the message says why.
