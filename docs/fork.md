# Where this fork leaves upstream

This fork tracks [diegoquinfa/dqfinance](https://github.com/diegoquinfa/dqfinance) as `upstream` and keeps its own features on top. This file lists every place where `develop` no longer matches `upstream/develop`, so that a sync from upstream, or a pull request back to it, starts from a known list instead of a surprise.

**Rule:** every change that upstream does not have is a row in the table. A row names the commits that carry it, why it exists, and what we intend to do with it upstream. A change with no row is a bug in this document.

Checked against `upstream/develop` at `31cde7d` on 2026-12-09.

## How to refresh this file

```sh
git fetch upstream
git log --oneline upstream/develop..develop          # commits we have and upstream does not
git diff --stat upstream/develop develop             # what actually differs
git range-diff upstream/develop~5..upstream/develop develop~5..develop   # after a rebase or a cherry-pick
```

If a divergence disappears (upstream merged our work, or we dropped it), delete its row. If a new one appears, add it before opening the pull request that introduces it.

When bringing upstream in, merge `upstream/develop` into `develop` (never rebase a shared branch), then walk this table: the merge is done when every row still describes reality.

## Divergences

| # | Area | Commits | Why | Upstream |
| --- | --- | --- | --- | --- |
| D1 | Invite-only sign-up; the guest demo removed | `51e7ca3` (29 files, −1115 lines) | This instance is personal and closes registration. Diego's deployment offers open sign-up and a guest demo, so this is a product decision, not a fix | Keep local. Could be offered as an optional flag, not as a default |
| D2 | Light theme with a two-palette token layer | `c080fb8` (21 files) | Personal preference | Candidate: purely additive, no behavior change. Would need Diego's agreement on the token layer |
| D3 | Spain Spanish copy | `6ab8f39` (2 files) | The instance is used in Spain, the catalog was neutral Latin American | Candidate, small. Could ship as a locale variant (`es-ES`) instead of changing `es` |
| D4 | Hydration warning from the theme script | `482e387` (1 file, +2/−1) | A real bug: the page the server sent did not match the client | Candidate: a bug fix anyone deploying would want |
| D5 | Sign-in bounce on a throttled session read | `ac9eb02` (6 files) | `GET /get-session` fell under Better Auth's 60/minute per-IP limit, and the shell read any failure as signed out. Link-hover preloads burned the budget (PR #9) | Candidate: a real bug, likely to hit any deployment. Best first PR to upstream |
| D6 | Bank sync with each user's own Enable Banking application | `feat/enable-banking-byo` (PR #10) | European open banking is what this instance needs; upstream targets Colombia | Keep local for now. Could be proposed later as an opt-in feature; the credential storage and the callback are the parts worth upstreaming |
| D7 | Fork process docs and tooling | `8e73a3d`, `3921dcb`, `b49e123`, this file | Branch protection, the Node 24 test caveat, the Gentle Graph ignore, the divergence list | Never. It documents how this fork is run |
| D8 | Upstream realignment bookkeeping | `bb7b564`, `34e7f23`, `2083bdb` | Merge bookkeeping for the last sync | Never |

## Bringing a change back upstream

A change that upstream could want is worth preparing while it is fresh, not months later:

1. Branch from `upstream/develop`, not from `develop`, and cherry-pick only the commits the row names.
2. Drop anything that depends on a local decision (a copy key, a settings entry only this fork has).
3. Run the project's checks there (`pnpm check-types && pnpm test && pnpm build`), not here.
4. Open the pull request against `upstream/develop` and put the link in this table's `Upstream` column, so the row stops being a guess.

Upstream's own conventions win over ours in that pull request: their language, their commit style, their scope.

## Keeping the cost of a merge low

- Prefer additive changes over edits to shared files. A new module merges cleanly; a rewritten helper conflicts every time.
- Keep the generated migrations in their own commits. A conflict in a snapshot file is noise that hides the real one.
- Never put a local-only edit inside a file that upstream is actively changing (`AGENTS.md`, `wrangler.jsonc`, the i18n catalogs) without a row here.
- Merge `upstream/develop` into `develop` at least once a month. The longer the gap, the worse the merge, and this table is only as useful as the merge is recent.
