### Added

- **Start over without deleting the account** (PR #138, #135) — **Daniel Cózar** (`@dcozargrafia`):
  - Settings → Data and account has "Start over": it deletes the ledger, the settings, the webhooks and the uploaded files, revokes the bank consents, and goes back to onboarding.
  - The sign-in, the role, the authorized MCP clients, the bank provider credentials and the devices that get notifications stay, so the only administrator can do it too.
  - It asks for the password and the email, like deleting the account, and both share one limit of failed attempts.
