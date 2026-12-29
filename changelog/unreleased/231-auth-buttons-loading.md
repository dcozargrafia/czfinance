### Fixed

- **The demo and agent authorization buttons no longer stay loading** (PR #237, #231) — **Daniel Cózar** (`@dcozargrafia`):
  - With no answer in 15 s, "Try the demo", Allow and Deny can be pressed again, and an error says to check the connection.
  - A second try at the demo goes on with the guest the first one made, instead of failing every time.
  - The authorization page says when it could not check which application asks for access, and offers to try again. Allow stays off until it knows; Deny always works.
