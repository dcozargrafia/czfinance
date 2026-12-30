### Fixed

- **The session no longer expires while the app is in use** (PR #PENDING, #251) — **Daniel Cózar** (`@dcozargrafia`): loading data could renew the session on the server and not in the browser, which then asked to sign in again days later. The two are now renewed together, when the app opens, on moving between pages and on coming back to it.
