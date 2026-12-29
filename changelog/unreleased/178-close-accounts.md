### Added

- **Close an account, a cash wallet or a card** (PR #PENDING, #178) — **Daniel Cózar** (`@dcozargrafia`):
  - "Close or delete", on the page of each one, closes what you no longer use. Its history, past net worth and charts stay as they were. An account closes its cards with it, and a card can close alone.
  - It closes only with nothing left to settle: a balance or a debt, a transfer in transit, a movement dated later, an active recurring expense or transfer, an open pocket or a connected bank. The dialog lists every reason at once, with a link to settle it.
  - Closed ones move to a Closed section at the end of Accounts, shown only when there is one, and reopen from there or from their page. They leave the pickers that record money and stay in the filter of Transactions.
  - On a closed one, the amount, date and account of a movement cannot change; its title, details and category can.
  - One created by mistake, with no history, can be deleted. The last account of a bank takes the bank with it, and the dialog says so before.
  - Agents see which ones are closed and cannot record money on them. Closing, reopening and deleting are only in the web app.

### Fixed

- **A balance that did not load no longer shows as 0 in the pickers** (PR #PENDING, #178) — **Daniel Cózar** (`@dcozargrafia`):
  - When the balances fail to load, the account pickers show the accounts without an amount.
