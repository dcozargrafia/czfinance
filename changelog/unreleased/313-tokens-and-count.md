### Changed

- **The inbox count looks the same everywhere** (PR #PRNUM, #313) — **Daniel Cózar** (`@dcozargrafia`):
  - The bottom bar, the phone menu and the sidebar show it as a figure on a square `ink` fill. The folded sidebar shows the figure too, where it had only a dot.
  - A screen reader hears what it counts in every place, and only once.
  - The new movement button of the desktop header is 44 px high, like the other main actions.

### Development

- **`@cozardev/tokens` 0.5.0** (PR #PRNUM, #313) — **Daniel Cózar** (`@dcozargrafia`):
  - The section mark reads `--led-size`, and the button that folds the sidebar takes the small cut. `Counter` is new in `@dqfinance/ui`, with its page in the catalogue.
