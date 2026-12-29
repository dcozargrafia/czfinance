### Removed

- **Savings goals** (PR #226, #186) — **Daniel Cózar** (`@dcozargrafia`):
  - The Savings screen, its menu entry and the confetti on reaching a goal are gone. `/savings` now answers "page not found".
  - The goals already saved, and what was put into them, are deleted from the database. The full export no longer has them.
  - The MCP tools `list_savings_goals`, `create_savings_goal`, `add_savings_contribution` and `delete_savings_goal` are gone.
  - Pockets and accounts of type Savings do not change, and the forecast gives the same numbers as before.
