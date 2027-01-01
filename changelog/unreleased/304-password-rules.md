### Security

- **Rules for new passwords** (PR #304) — **Daniel Cózar** (`@dcozargrafia`):
  - A new password, on sign-up, change or reset, has at least 12 characters and does not appear in known data leaks. A password already in use keeps working, whatever its length.
  - The check asks Have I Been Pwned with the first 5 characters of the password's hash, and the privacy page says so. If the service does not answer, the password is accepted.
- **A sign-in limit per account** (PR #304) — **Daniel Cózar** (`@dcozargrafia`):
  - After 20 failed attempts an account's sign-in waits an hour. Resetting the password by email gets in sooner, so setting up email is recommended. Sessions already open are not affected.
  - The limit per IP is announced in the app's language.
