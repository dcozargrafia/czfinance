### Development

- **The sweep frees worktrees held by finished sessions** (PR #110, #109) — **Daniel Cózar** (`@dcozargrafia`):
  - A finished worker session can keep its agent process alive inside its worktree (T3 Code does until the thread is archived). The `issue-work` sweep now tells such a session from a live one and ends it before removing the worktree.
