---
name: release
description: Ship a release from develop, or the version bump and tag of a hotfix, through to the production deploy.
argument-hint: "[patch|minor|major|hotfix]"
disable-model-invocation: true
---

# Release

The procedure and its rules are [Versioning and releases](../../../docs/git-and-deploy.md#versioning-and-releases) and [Hotfix](../../../docs/git-and-deploy.md#hotfix) in docs/git-and-deploy.md. This skill runs them, resumable from any session: start by reading the state, and pause at every point marked **wait**.

## 0. Read the state

```bash
git fetch --prune --tags origin
git describe --tags --abbrev=0 origin/main            # the last release
gh pr list --state all --base main --limit 5 --json number,title,state,headRefName,url
git merge-base --is-ancestor origin/main origin/develop && echo "develop has main"
```

| What you find | Step |
| --- | --- |
| No open PR into `main` | 1 |
| An open `release: vX.Y.Z` PR, or an open hotfix PR without its bump | 2 or 3 |
| A merged PR into `main` whose version has no tag | 4 |
| Tag pushed, `develop` lacks `main` | 5 |
| All of it done | 6 |

## 1. Propose

- **Release:** `origin/develop` has a green `check` (`gh run list --branch develop --limit 1`). List the fragments in `changelog/unreleased/` and the pull requests merged into `develop` since the last tag (`git log --merges --first-parent --oneline <tag>..origin/develop`); a merged pull request with something to tell and no fragment gets one written now, from its body.
- **Hotfix:** the `hotfix/*` pull request is open with its fix and its fragment.
- The bump follows the fragments: any `### Added` or `### Removed` → minor, otherwise patch (`### Development` alone is a patch), unless the argument says otherwise. An `### Added` or `### Removed` entry that only contributors see is misfiled: move it to `### Development` before proposing.

**Wait:** show the version, the fragments and the gaps, and get the maintainer's OK.

## 2. Prepare

1. Release: `git switch -c chore/release-X-Y-Z origin/develop`. Hotfix: switch to the hotfix branch.
2. `pnpm version:bump <patch|minor|major>`, then read the new `## [X.Y.Z]` section of `CHANGELOG.md` against the fragments: every entry there, none twice.
3. `pnpm check-types && pnpm test && pnpm build`, then commit `chore(release): prepare vX.Y.Z` and push.
4. Release: `gh pr create --base main --title "release: vX.Y.Z"`, its body the new changelog section. Hotfix: the existing pull request now carries the bump.

## 3. Wait for the merge

**Wait:** the maintainer merges the pull request into `main` from GitHub, with a merge commit. Its push deploys. Report the pull request and end; the next run resumes at step 4.

## 4. Tag

```bash
git fetch origin
git tag -a vX.Y.Z -m "vX.Y.Z" <merge commit on origin/main>
git push origin vX.Y.Z
```

## 5. Merge main back into develop

```bash
git switch develop && git pull --ff-only
git merge --no-ff origin/main -m "chore: merge main back into develop after the vX.Y.Z release"
git push origin develop
```

A conflict here means `develop` moved during a hotfix: keep both sides, and the fragments still unreleased on `develop`.

## 6. Watch the deploy

`gh run list --branch main --limit 1`: the `deploy-production` job ends green. A red deploy can leave production in several states: read its log (`gh run view <id> --log-failed`), whose last step names the state, and report it with the matching row of [Recovering production](../../../docs/git-and-deploy.md#recovering-production). The recovery is the maintainer's to run.

Done when: the tag is on `main`, `develop` contains `main`, the deploy is green, and you have reported the version and the run.
