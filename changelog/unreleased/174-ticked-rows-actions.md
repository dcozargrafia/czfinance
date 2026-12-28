### Fixed

- **The actions for ticked rows are always in sight** (PR #213, #174) — **Daniel Cózar** (`@dcozargrafia`):
  - On Movements and To review, ticking a row anywhere in the list shows how many are ticked and what can be done with them in a row above the bottom bar, and nothing on the page moves. They used to sit above the list, thousands of pixels away in a long one.
  - The actions used less are under "More", which says in words why one is not available: on a phone that reason could not be read.
  - With the keyboard, "Go to the actions" follows the ticked checkbox, and Escape goes back to it.
