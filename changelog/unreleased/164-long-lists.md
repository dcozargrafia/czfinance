### Added

- **Every movement and transfer can be reached** (PR #188, #164) — **Daniel Cózar** (`@dcozargrafia`):
  - Movements and Transfers show 100 rows, say when there are more, and bring the next ones with "See more". Before, the list stopped at 100 without a word.
  - Rows ticked on Movements stay ticked when more load. A change of filter or search now clears them, so no action falls on a row out of sight.
  - Over MCP, `list_transactions`, `search_transactions` and `list_transfers` return a `nextCursor` while there are more rows, and take it as `cursor`. Reconnect the assistant if it does not see the new field.
  - `GET /api/transactions/page` and `GET /api/transfers/page` answer `{ items, nextCursor }`; the existing list routes do not change.
