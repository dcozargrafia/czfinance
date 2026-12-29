### Changed

- **Budgets and spending by category are one screen** (PR #238, #187) — **Daniel Cózar** (`@dcozargrafia`):
  - `/spending` shows the budget of each category beside what it spent, what is left or how far over it is, and the budget as a line in the chart. A category with a budget and no spending shows too, at zero.
  - A budget is set, changed and removed there. Budgets leaves the menu, and `/budgets` leads to `/spending`.
  - A budget push opens its category on `/spending`, with the budget in sight; it opened the home page.
  - Changing the amount of a budget lets its alerts fire again that month. It keeps its currency unless another is given, also through MCP (`set_budget`).
  - One word across the app: "presupuesto" in Spanish and "budget" in English, instead of "tope" and "limit".
