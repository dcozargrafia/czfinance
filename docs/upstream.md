# Upstream

CZFinance started as a fork of [diegoquinfa/dqfinance](https://github.com/diegoquinfa/dqfinance) and is now its own product. Upstream is a read-only reference: take a defect or security fix that matters here, never sync for parity. The `upstream` remote stays configured so a fix can still travel either way.

## What differs

The content decides, not the commits: a change can land upstream through a cherry-pick or a squash, so a commit missing there proves nothing.

```sh
git fetch upstream
git diff --stat upstream/develop develop
```

## Worth proposing back

Checked against `upstream/develop` at `b342114` on 2026-12-19. Only fixes with no local assumption; features stay here.

| Fix | Commit | Files |
| --- | --- | --- |
| A throttled session read (429) no longer signs the user out | `ac9eb02` | `apps/api/src/features/auth/auth.ts`, `apps/web/src/features/settings/session-guard.ts` |
| The pre-commit hook is executable (`100644` → `100755`), so git runs it | `1f11c14` | `.githooks/pre-commit` |
| `apps/web` pins TypeScript `7.0.2` like the root and `apps/api` | `7432f72` | `apps/web/package.json`, `pnpm-lock.yaml` |

To send one: branch from `upstream/develop`, cherry-pick it, run the checks there, open the pull request against `upstream/develop`, and delete its row here once it merges. Upstream's conventions win inside that pull request.
