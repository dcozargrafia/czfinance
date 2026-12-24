### Added

- **Readable titles for bank and imported movements** (PR #136, #131) — **Daniel Cózar** (`@dcozargrafia`):
  - In the review inbox and the CSV import preview, each row's title can be changed before accepting, and the movement is booked with it.
  - When a movement comes from a merchant the user already renamed, both screens propose that title; with nothing learned, the bank's text stays.
  - The bank's text is kept beside the title, so the duplicate check, the category and contact suggestions and the subscription suggestions give the same results whether a title was changed or not.
  - The `import_transactions` MCP tool takes an optional `statementTitle` per row, the statement's own text when `title` is a name given to it.
