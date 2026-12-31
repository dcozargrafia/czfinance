### Fixed

- **A long text from the bank is kept whole** (PR #289, #271) — **Daniel Cózar** (`@dcozargrafia`):
  - The inbox shows the part that does not fit in the title under it, and the movement's details say all of it, up to 2,000 characters. Before, the sync dropped what came after 120.
  - Movements already synced stay as they are: only new ones have their whole text.
