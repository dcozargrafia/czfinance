### Fixed

- **The setup wizard proposes the currency of your country** (PR #190, #166) — **Daniel Cózar** (`@dcozargrafia`):
  - Spain proposes EUR and Colombia COP, instead of Colombian pesos for everyone. Changing the country changes the proposal, unless you already chose a currency.
  - A country without a clear currency leaves the field empty, and the wizard cannot finish until you choose one.
