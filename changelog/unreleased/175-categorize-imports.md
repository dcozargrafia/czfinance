### Added

- **Categories in the statement import, and for many movements at once** (PR #217, #175) — **Daniel Cózar** (`@dcozargrafia`):
  - The import preview proposes the category you gave earlier movements like each row, and lets you change it, one row or several ticked ones at a time. Until now every row was booked under "Other expenses".
  - On `/transactions`, the ticked movements can change category together. With expenses and incomes ticked, each kind takes its own; a transfer's fee and FX difference keep theirs.
  - `import_transactions` returns the proposed category (`suggestedCategoryId`) in its dry run.

### Changed

- **The proposed category learns from every movement** (PR #217, #175) — **Daniel Cózar** (`@dcozargrafia`): the inbox only learned from the bank charges you had accepted there; now a movement recorded by hand or imported from a statement teaches it too.
