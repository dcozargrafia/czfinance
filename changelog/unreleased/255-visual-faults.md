### Changed

- **Each page has its own title in the tab** (PR #322, #255) — **Daniel Cózar** (`@dcozargrafia`):
  - The tab, the history and a screen reader say `Movements - CZFinance`, in your language. The page of an account says Accounts, never its name.

### Fixed

- **Labels, dialogs and links that did not fit or did not arrive** (PR #322, #255) — **Daniel Cózar** (`@dcozargrafia`):
  - With the system's "reduce motion" on, the charts cut the start of their axis labels: "-110K" could read "110K", a negative that looked positive.
  - Movements no longer scrolls sideways on a narrow phone, nor does the dialog that converts a recurring expense into a transfer.
  - A link to the bank connections or to the expected incomes now reaches its section, also while the page loads.
  - Settings offers to turn notifications off, not on, when the app has just subscribed the browser by itself.
  - The amount of an inactive cost of an account no longer sticks out past its row.
