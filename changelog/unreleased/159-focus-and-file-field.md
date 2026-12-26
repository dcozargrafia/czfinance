### Fixed

- **Focus marks and the file field** (PR #TBD, #159) — **Daniel Cózar** (`@dcozargrafia`):
  - The text of a file field ("Choose file") sits in the middle of the field, not at its top.
  - A row of the desktop rail shows the same focus outline as every other control. The rows are a little further apart so it never touches the next one, and it is whole on the collapsed rail too.
  - Moving through an open list or menu, the active row has a complete outline inside its edge. Before, the panel cut its sides, and searchable lists marked the row with a background that was hard to see in the dark theme.
