### Development

- **`pnpm format:check` ignores what git ignores** (PR #118, #112) — **Daniel Cózar** (`@dcozargrafia`):
  - `pnpm format` and `pnpm format:check` now run Prettier on the files git would commit, so local tool state hidden by a nested or global git ignore (`.atl/`, `.claude/settings.local.json`) no longer fails the check on one machine while CI passes.
