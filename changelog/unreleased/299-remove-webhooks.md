### Removed

- **Webhooks** (PR #311, #299) — **Daniel Cózar** (`@dcozargrafia`):
  - The app no longer calls a URL of yours when a recurring expense, a recurring transfer or a card payment falls due. Push notifications give the same warnings, once each, on every device where they are turned on.
  - The Webhooks section of Settings, the `/api/webhooks` routes and the three MCP tools `list_webhooks`, `create_webhook` and `delete_webhook` are gone, and so are the webhooks already saved.
