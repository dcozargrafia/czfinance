### Security

- **Dependencies past their security advisories** (PR #123, #122) — **Daniel Cózar** (`@dcozargrafia`):
  - The server runs on Hono 4.13.27 and Seroval 1.6.12, past their advisories on route middleware, form validation, CSRF and page serialization. None of the Hono middleware bypasses was reachable in this app: every protected route kept asking for a session.
  - Better Auth moves to 1.7.31, with 21 releases of fixes to sessions and OAuth tokens, among them a refresh token granted without `offline_access` that kept working after the user's session ended.

### Development

- **Vite 8.3.8 and a route guard test** (PR #123, #122) — **Daniel Cózar** (`@dcozargrafia`):
  - Vite moves past the advisory that let a dev server exposed on the network run remote code.
  - A test sends every protected API route, with an encoded line break in each part of its path, without a session, and fails if any answers past its guard.
  - The MCP route no longer passes a key loader through `jwksUrl`: Better Auth now reads the signing keys in-process by default.
