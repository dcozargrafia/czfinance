# Git and deploy

`main` is production. `develop` is where work meets before production. GitHub
Actions checks every pull request and deploys `main`.

```mermaid
flowchart LR
  F["feat/… fix/…"] -->|PR + check| D[develop]
  D -->|"chore/release-… PR + check"| M[main]
  M -->|push| P["D1 migrations → Worker"]
  H["hotfix/…"] -->|PR + check| M
  M -->|merge back| D
```

## Branches

| Branch | Role | Rules |
| --- | --- | --- |
| `main` | Production. Every push migrates and deploys. | Only receives pull requests from `develop` or a `hotfix/*` branch. |
| `develop` | Integration. Accumulates finished work. | Receives feature branches through a PR with a green `check`. |
| `<type>/<issue>-<slug>` (`feat/`, `fix/`, `docs/`, `chore/`) | One issue. | Branch from `develop`, PR back into `develop`. |
| `chore/release-X-Y-Z` | One release. | Branch from `develop`, PR into `main`. |
| `hotfix/<issue>-<slug>` | Urgent production fix. | Branch from `main`, PR into `main`, then merge `main` back into `develop`. |

Merge style: every pull request lands with a **merge commit**, into `develop`
and into `main` alike, so `develop` stays an ancestor of `main` and the next
release does not replay old commits. After a release or a hotfix, merge `main`
back into `develop` right away.

Stacked pull requests (a child PR whose base is its parent's branch) land only
through `develop`: once the parent is merged, retarget the child to `develop`
before merging it. Merged into the parent branch instead, the child's work stays
there and never reaches `develop` (it happened with #17, recovered by a PR from
`feat/cozar-tokens`). When the split is not needed for review, open the child
against `develop` from the start.

## CI — `.github/workflows/ci.yml`

| Event | `check` | `deploy-production` |
| --- | --- | --- |
| Pull request | yes | no |
| Push to `develop` | yes | no |
| Push to `main` | yes | yes, after `check` |
| Manual (`workflow_dispatch`) | yes | only when run on `main` |

`check` runs the focused-test guard (`test.only` etc.), `pnpm check-types`,
`pnpm test`, `pnpm build` and `pnpm catalogue:build` (the component catalogue, which is
never deployed).

`deploy-production` rebuilds and runs `pnpm run deploy`, which is
`wrangler d1 migrations apply DB --remote` followed by `wrangler deploy`, in the
`production` environment. It is serialised by its own concurrency group: two
merges never deploy at the same time and a running deploy is never cancelled.

> **A merge to `main` applies the pending D1 migrations to the production
> database.** That is what the documented deploy path does; keep migrations
> backward compatible with the previous Worker version so a rollback stays
> possible. While the Cloudflare credentials are missing, the job skips the
> deploy with a warning annotation instead of failing `main`.

## One-time setup

Create these repository secrets in **Settings → Secrets and variables → Actions**:

| Secret | Value |
| --- | --- |
| `CLOUDFLARE_API_TOKEN` | API token with **Workers Scripts: Edit** and **D1: Edit** for the account. |
| `CLOUDFLARE_ACCOUNT_ID` | Account ID from the Cloudflare dashboard. |

The Worker secrets (`BETTER_AUTH_SECRET`, the email provider variables, the
`VAPID_*` push keys and `BANK_CREDENTIALS_KEY`) are **not** part of the workflow:
they live in the Worker and `wrangler deploy` leaves existing secrets untouched.
How to generate and what happens without them: [README](../README.md#deploying-this-instance).

## Rolling back

```bash
pnpm exec wrangler deployments list
pnpm exec wrangler rollback <deployment-id>
```

A rollback reverts the Worker, not the database. Land the revert on `main`
afterwards so the next deploy does not re-ship the broken version.

## Who merges

An agent pushes branches and opens pull requests; the maintainer merges them
from the GitHub web UI. Never write files to the repository through
the GitHub API: commits made that way are not attributed to their author.

## Branch protection

The repository is **public**, so branch protection needs no paid plan. `main` is
protected:

| Setting | Value |
| --- | --- |
| Pull request required | yes, 0 approvals |
| Required status check | `check`, branch up to date not required |
| Administrators | enforced, no bypass |
| Force pushes | blocked |
| Deletions | blocked |

`git push` to `main` fails for everyone, admins included, so a local merge
cannot land there.

`develop` has a lighter rule: **deletions and force pushes blocked**, admins
enforced, no pull request and no check required. Merging `main` back into it
after a release or a hotfix stays a direct push; feature work still lands
through a pull request.

GitHub **deletes a pull request's head branch when it merges** (Settings →
General → *Automatically delete head branches*). The rule on `develop` is what
keeps a pull request from `develop` to `main` from deleting it; the release flow
never opens one, it uses a `chore/release-*` branch. Only the local branch is
left to delete after a merge.

Change the settings in **Settings → Branches**, or read and write the same values
with `gh api repos/<owner>/<repo>/branches/<branch>/protection`.

## Changelog

User-facing and contributor-facing changes are recorded in [CHANGELOG.md](../CHANGELOG.md) (Keep a Changelog). A pull request never edits it: it adds a fragment to [changelog/unreleased/](../changelog/unreleased/README.md), so parallel branches never conflict there. The release folds the fragments into its dated section.

## Versioning and releases

The monorepo uses [Semantic Versioning](https://semver.org/) in lockstep across the root `package.json`, `apps/api`, `apps/catalogue`, `apps/web`, `packages/i18n` and `packages/ui`. Before 1.0, the version tells users of the app what changed for them, so the fragments decide the bump: any `### Added` or `### Removed` (something a user gains or loses) bumps the minor; anything else, `### Development` included, bumps the patch. `### Development` holds what only contributors see (skills, tooling, CI, docs for contributors), so a release made only of it is a patch.

A release (the `release` skill runs these steps):

1. From an up-to-date `develop` with a green `check`, branch `chore/release-X-Y-Z`.
2. Run `pnpm version:bump <patch|minor|major|X.Y.Z>`: it bumps every manifest, folds the fragments into a dated `## [X.Y.Z]` section, and deletes them. Review that section, then commit `chore(release): prepare vX.Y.Z`.
3. Open the PR into `main`, titled `release: vX.Y.Z`. The maintainer merges it with a merge commit, and the push to `main` deploys.
4. Tag the merge commit on `main` (`git tag -a vX.Y.Z -m "vX.Y.Z"`) and push the tag.
5. Merge `main` back into `develop` and push, so `develop` carries the bump and the emptied fragment folder.

What `pnpm version:bump` does, as measured:

- It leaves an **empty `## [Unreleased]`** above the dated section.
- It is idempotent: if `## [<next version>]` already exists it skips the changelog, so a re-run after a failed commit does not duplicate it.
- A fragment with a heading outside Keep a Changelog's sections and `### Development` stops it before anything is written.
- The date defaults to the **UTC** day; `--date YYYY-MM-DD` sets it.
- It rewrites each manifest with `JSON.stringify(pkg, null, 2)`.
- It makes **no** git operation.

## Hotfix

For a bug in production that cannot wait for the next release. A bug found on `develop` is a plain `fix/` branch instead.

1. Branch `hotfix/<issue>-<slug>` from an up-to-date `main`, fix it with a test, and add its fragment.
2. On the same branch, run `pnpm version:bump patch` and commit `chore(release): prepare vX.Y.Z`. The hotfix is its own release.
3. Open the PR into `main` with `Closes #<issue>`: `main` is the default branch, so this merge closes the issue by itself.
4. After the maintainer merges: tag, push the tag, merge `main` back into `develop` and push, as in a release.

If `develop` already holds fragments for the next release, they stay where they are: the hotfix only folds its own, because only its own exist on `main`.
