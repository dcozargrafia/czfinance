# Working with upstream

The procedures behind [fork.md](./fork.md), whose index lists the divergences and links each one to its entry under [divergences/](./divergences/).

## How to refresh fork.md

```sh
git fetch upstream
git diff --stat upstream/develop develop   # what actually differs: the source of truth
git log --oneline upstream/develop..develop <path>   # which of our commits carried it
git range-diff upstream/develop~5..upstream/develop develop~5..develop
```

`git log upstream/develop..develop` alone is **not** the answer, and fork.md's first version got it wrong: a change can land upstream through a cherry-pick, a squash or a merge from `main`, so our commit stays unreachable by hash while its content is already there. `git diff` decides; `git log` only explains.

If a row's paths stop showing in the diff, upstream took it (or we dropped it): delete the row from the index and its `## D<number>` section from the area file under `docs/divergences/`. If a new path appears, add the index row and its entry in the area file that fits (a new area file if none does) before opening the pull request that introduces it.

Who keeps this true: whoever opens the pull request. `AGENTS.md` and `CODING_STANDARDS.md` make it part of the change, and `.github/pull_request_template.md` asks for it on every pull request, so neither an agent nor a person has to remember fork.md exists.

## Sending a change back upstream

1. Branch from `upstream/develop`, not from `develop`, and cherry-pick only the commits the row names.
2. Drop anything that depends on a local decision: a copy key, a settings entry only this fork has, a branch-protection claim.
3. Run the project's checks there (`pnpm check-types && pnpm test && pnpm build`), not here.
4. Open the pull request against `upstream/develop` and put its link in the row, so the status is a fact and not a guess.

Upstream's conventions win inside that pull request: their language, their commit style, their scope.

## Keeping the cost of a merge low

- Prefer additive changes over edits to shared files. A new module merges cleanly; a rewritten helper conflicts every time.
- Keep generated migrations in their own commits: a conflict in a snapshot file hides the real one.
- Never edit a file upstream changes often (`AGENTS.md`, `wrangler.jsonc`, the i18n catalogs) without a row here.
- No sync runs on a schedule (the Standing in [fork.md](./fork.md)): take from upstream only a defect or security fix that matters here, and walk the table in that change.
