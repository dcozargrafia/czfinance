### Changed

- **One mark for each kind of state** (PR #321, #317) — **Daniel Cózar** (`@dcozargrafia`):
  - What is in force or happening now has a full dot (a connected bank, a synced account, an active invite, a transfer in transit), what has not happened yet has a hollow one (a payment to make, an expected income, a bank that has not answered), and what is over or turned off is only text.
  - An expired bank connection, a late income and a card payment whose statement is missing now read as warnings, with an icon, and a bank connection that did not finish reads as an error. Before, they looked like any other tag.
  - An invite created without its email sent is a warning and no longer looks like an error, and a blocked user is no longer red.
