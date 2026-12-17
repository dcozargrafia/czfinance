# Divergences — Small local choices (D1–D5)

Index and rules: [fork.md](../fork.md). How to refresh, send back upstream and keep merges cheap: [fork-workflow.md](../fork-workflow.md).

## D1

| How | Detail |
| --- | --- |
| What | A throttled session read no longer signs the user out |
| Files | `apps/api/src/features/auth/auth.ts`, `apps/api/src/features/auth/rate-limit.test.ts`, `apps/web/src/features/settings/session-guard.ts`, `apps/web/src/test/session-guard.test.tsx`, and the two docs that claimed the limiter was in memory: `docs/plans/2026-10-20-email-design.md`, `odd/tasks/transactional-email.md` |
| Our commits | `ac9eb02` (PR #9) |
| Why | `GET /get-session` fell under Better Auth's 60/minute per-IP rule, link-hover preloads burned it, and the shell read the 429 as signed out. Any deployment hits this |
| Upstream | **Candidate, first choice.** A bug fix with no local assumptions, and upstream still has neither half: `get-session` appears nowhere in its `auth.ts`, and its `session-guard.ts` still reads the session without checking the error |

## D2

| How | Detail |
| --- | --- |
| What | Local notes in `AGENTS.md` |
| Files | `AGENTS.md` |
| Our commits | `266cf3f` (dual Pi sessions and `mem_save`), `3921dcb` (Node 24 sqlite warning) |
| Why | How this checkout is run; the Node 24 note explains a test failure that is not a defect |
| Upstream | Never as-is. The Node 24 note could go upstream as a test fix, not as a note |

## D3

| How | Detail |
| --- | --- |
| What | This fork's branch protection, and the way its pull requests land |
| Files | `docs/branching.md` |
| Our commits | `8e73a3d` (the protection enabled on `main`), `5def609` (stacked pull requests land through `develop`) |
| Why | Describes `main` protected with pull requests only, admins enforced, and releases merged through the GitHub UI; also the stacked-PR rule, written after a child merged into its parent's branch left its work stranded outside `develop` |
| Upstream | Never. It documents this fork's repository settings and workflow |

## D4

| How | Detail |
| --- | --- |
| What | Gentle Graph artifacts ignored |
| Files | `.gitignore` |
| Our commits | `b49e123` |
| Why | A local indexing tool's regenerable files |
| Upstream | Never |

## D5

| How | Detail |
| --- | --- |
| What | The pre-commit hook is executable |
| Files | `.githooks/pre-commit` (mode `100644` → `100755`; the content is the same blob, `7e56100`) |
| Our commits | `1f11c14` |
| Why | Without the bit, `git` never runs the hook and the 5,000-token size check silently does nothing |
| Upstream | **Candidate.** Checked on 2026-12-10: upstream still carries `100644` on that same blob, so every contributor there is skipping the hook. The fix is one `chmod +x` |
