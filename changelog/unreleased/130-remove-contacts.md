### Removed

- **Contacts** (PR #139, #130) — **Daniel Cózar** (`@dcozargrafia`):
  - The Contacts screen, its menu entry and every contact picker are gone: recording, importing or reviewing a movement never asks who it was with. A movement says it through its title and the bank's text.
  - A movement recorded by hand without a title now shows its category where it showed the contact.
  - The MCP tools `list_contacts`, `get_contact`, `create_contact`, `update_contact` and `delete_contact` are gone. The other tools ignore a contact sent to them: `list_transactions` and `summarize_transactions` filtered by one now answer with every movement.
  - The movements CSV no longer has the `counterparty` column. The contacts already saved stay in the database, and in the full export, until a later release drops them.
