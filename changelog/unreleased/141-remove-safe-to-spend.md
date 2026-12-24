### Added

- **A credit card's page shows its cycle and statement** (PR #146, #141) — **Daniel Cózar** (`@dcozargrafia`):
  - The new Statement section says when the card last cut, when to pay, what is left to pay and what was charged since. The statement is recorded and corrected there; before, only Budgets could do it.
  - When the statement of the last cut is not recorded, the section says the forecast does not count it yet, and keeps an unpaid earlier statement in sight.
  - The new MCP tool `list_card_cycles` gives an assistant the same figures.

### Removed

- **Safe to spend and the monthly target** (PR #146, #141) — **Daniel Cózar** (`@dcozargrafia`):
  - Budgets no longer opens with "What you can spend today": it holds only the limits per category.
  - The monthly target is gone from the settings and from the full export, and the saved one is deleted from the database.
  - The MCP tool `safe_to_spend` is gone. For the cards it listed, use `list_card_cycles`.
  - The forecast gives the same numbers as before.
