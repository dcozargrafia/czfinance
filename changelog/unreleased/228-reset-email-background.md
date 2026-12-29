### Fixed

- **A password reset answers without waiting for the email** (PR #229, #228) — **Daniel Cózar** (`@dcozargrafia`):
  - The answer no longer takes longer when the email has an account: the message is sent after it, and a failed send is still logged.
  - A send over SMTP stops after 20 seconds, connection included, so a server that does not answer no longer keeps it open.
