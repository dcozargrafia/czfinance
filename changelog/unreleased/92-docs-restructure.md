### Changed

- **Docs restructured for any agent** (PR #94, #92) — **Daniel Cózar** (`@dcozargrafia`):
  - `AGENTS.md` is the one entry point (`CLAUDE.md` imports it, `.claude/skills` links `.agents/skills`). Shipped plans, `odd/` task logs and the divergence register are gone; `docs/domain.md` keeps the design decisions and `docs/upstream.md` the fixes worth proposing back. `architecture.md` gains code and deployment diagrams; `features.md`, `screens.md` and the README are slimmed; `mcp.md` lists all 67 tools.
  - React Doctor leaves the pre-commit hook and runs on demand with `pnpm lint:react`.
