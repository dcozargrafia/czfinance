### Development

- **`security-audit` skill** (PR #296, #294) — **Daniel Cózar** (`@dcozargrafia`):
  - Audits the whole app, a pull request or a branch with checks written for this code, mapped to the OWASP Top 10 (2025) and the API Security Top 10 (2023). It separates what was reproduced locally from what is only suspected, and says what was not covered.
  - The OWASP editions live in their own file. Each audit says when a newer one is out, and `/security-audit update` prepares the change.
  - `AGENTS.md` says how an exploitable flaw is reported and fixed without publishing it.
