### Security

- **Security headers on every answer** (PR #303) — **Daniel Cózar** (`@dcozargrafia`):
  - Pages, the API, `/mcp` and the static files say that the app is never framed, that a file is only what its type says, that this host is always HTTPS, and that a link to another site carries the app's address without its path.
  - Pages carry a content security policy that only reports: the browser writes in its console what it would refuse, and blocks nothing. `docs/architecture.md` says how it works and how to enforce it.
- **An access log in the Worker's logs** (PR #303) — **Daniel Cózar** (`@dcozargrafia`):
  - Failed sign-ins, failed password checks, limits reached, role changes and bans are events, kept for seven days. They name a user by id, never by email.
  - A failure is logged with its reason and without the values it was handling, and the logs of each request keep its path and not its query.

### Development

- **Two more checks in `security-audit`** (PR #303) — **Daniel Cózar** (`@dcozargrafia`): what a role may do through Better Auth's own routes, and how many calls out one request can cause.
