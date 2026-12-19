### Development

- **Merged branches clean themselves up** (PR #106, #105) — **Daniel Cózar** (`@dcozargrafia`):
  - GitHub deletes a pull request's head branch when it merges, and `develop` is protected against deletion and force pushes (no pull request required, so merging `main` back stays a direct push). `docs/git-and-deploy.md` describes both.
