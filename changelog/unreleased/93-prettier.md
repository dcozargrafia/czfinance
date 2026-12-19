### Development

- **Prettier formats the code** (PR #102, #93) — **Daniel Cózar** (`@dcozargrafia`):
  - `.prettierrc.json` holds the style (single quotes, semicolons, two-space indent, 120 columns) and `.prettierignore` leaves out Markdown, generated files and third-party skills. `pnpm format` writes it and CI's `check` job runs `pnpm format:check`.
  - The codebase was reformatted in one commit, listed in `.git-blame-ignore-revs` so `git blame` skips it.
