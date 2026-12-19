### Development

- **Worker sessions report back to their coordinator** (PR #104, #103) — **Daniel Cózar** (`@dcozargrafia`):
  - `issue-work` tells a session that was handed its issue to send the handing session a few lines (pull request URL, what changed, what is unverified) once the pull request is open or when it stops blocked, when its harness can message other sessions. A coordinator names its own session in the hand-off brief.
