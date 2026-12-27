### Fixed

- **Adjust a balance with a future movement recorded** (PR #197, #169) — **Daniel Cózar** (`@dcozargrafia`):
  - With a movement dated in the future, adjusting that account or card always failed saying the balance had changed. The adjustment now starts from the balance on screen, and the future movement still counts when its date arrives.
  - Over MCP, `list_accounts` gives the balance on screen too; it included future movements.
  - An adjustment dated in the future is refused: it would erase the movements recorded until that date.
