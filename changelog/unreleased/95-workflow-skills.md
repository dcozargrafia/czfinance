### Added

- **Workflow skills and changelog fragments** (PR #96, #95) — **Daniel Cózar** (`@dcozargrafia`):
  - Three project skills carry an issue from idea to production: `issue-write` defines the problem, `issue-work` takes one issue from claimed to closed in its own worktree, resumable from any session, and `release` runs a full deploy or a hotfix, started only by hand. Each pull request now leaves a fragment in `changelog/unreleased/`, which `pnpm version:bump` folds into `CHANGELOG.md`.
