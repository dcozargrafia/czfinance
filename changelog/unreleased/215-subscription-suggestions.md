### Fixed

- **Two subscriptions of one merchant are answered one by one** (PR #218, #215) — **Daniel Cózar** (`@dcozargrafia`):
  - When a merchant charges two plans, dismissing one suggestion on Recurring, or turning it into a recurring expense, leaves the other. Before, both went.
  - A suggestion you converted does not come back after you rename the recurring expense or its price changes. Suggestions dismissed before this version show once more.
