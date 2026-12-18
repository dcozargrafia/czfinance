# Branches, CI and deploys

`main` is production. `develop` is where work meets before production. GitHub
Actions checks every pull request and deploys `main`.

```mermaid
flowchart LR
  F["feat/… fix/…"] -->|PR + check| D[develop]
  D -->|release PR + check| M[main]
  M -->|push| P["D1 migrations → Worker"]
  H["hotfix/…"] -->|PR + check| M
  M -->|merge back| D
```

## Branches

| Branch | Role | Rules |
| --- | --- | --- |
| `main` | Production. Every push migrates and deploys. | Only receives pull requests from `develop` or a `hotfix/*` branch. |
| `develop` | Integration. Accumulates finished work. | Receives feature branches through a PR with a green `check`. |
| `feat/<topic>`, `fix/<topic>` | One change. | Branch from `develop`, PR back into `develop`. |
| `hotfix/<topic>` | Urgent production fix. | Branch from `main`, PR into `main`, then merge `main` back into `develop`. |

Merge style: **squash** into `develop` (one commit per feature). Release PRs
`develop` → `main` use a **merge commit**, so `develop` stays an ancestor of
`main` and the next release does not replay old commits.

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
`pnpm test` and `pnpm build`.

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

## Commit attribution

Work that lands on `develop` is committed with `git` in a local checkout and then
pushed: `git push` keeps the identity of the commit object itself, so the branch
stays authored by its author. `main` accepts pull requests only, so release and
hotfix PRs are merged with the **merge button in the GitHub web UI**, signed in
as the maintainer, and the merge is attributed to that person.

Never merge a pull request through the GitHub API and never write files through
it: those actions are attributed to the GitHub App (`openbotgit[bot]`), which
then appears as a contributor of the repository. An agent opens the PR into
`main` and hands the merge to the maintainer.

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
cannot land there. `develop` is unprotected: merging `main` back into it after a
hotfix and squash-merging feature PRs locally before pushing `develop` need no
pull request.

Change the settings in **Settings → Branches**, or read and write the same values
with `gh api repos/<owner>/<repo>/branches/main/protection`.

## Versioning and releases

The monorepo uses [Semantic Versioning](https://semver.org/) in lockstep across
the root `package.json`, `apps/api`, `apps/web`, and `packages/i18n`, starting at
`0.1.0`. User-facing changes are recorded in [CHANGELOG.md](../CHANGELOG.md)
(Keep a Changelog format) under `## [Unreleased]` as work lands on `develop`.

When cutting a release from `develop` to `main`:

1. Run `pnpm version:bump <patch|minor|major|X.Y.Z>` on `develop` to bump all
   workspace manifests and promote `## [Unreleased]` into a dated section in
   `CHANGELOG.md`.
2. Commit the version bump (`chore(release): prepare vX.Y.Z`), open the release
   PR `develop` → `main`, and merge it with a **merge commit**.
3. Tag the merge commit on `main`: `git tag -a vX.Y.Z -m "vX.Y.Z"` and push the
   tag.

What `pnpm version:bump` does and does not do, as measured in 0.2.0:

- It leaves an **empty `## [Unreleased]`** above the dated section, ready for the
  next release, rather than deleting the heading.
- It is idempotent on the changelog: if `## [<next version>]` already exists it
  skips the stamp, so a re-run after a failed commit does not duplicate it.
- The date defaults to the **UTC** day; `--date YYYY-MM-DD` sets it.
- It rewrites each manifest with `JSON.stringify(pkg, null, 2)`, so a manifest
  that is not already in that shape gets reformatted.
- It makes **no** git operation: the commit, the PR and the tag are yours.

## Local development

`pnpm dev` serves the whole Worker on http://localhost:3000: Vite with the
Cloudflare plugin runs `apps/web/src/server.ts` in `workerd` — the web app, the
API on `/api/*` and `/.well-known/*`, `/mcp` — with HMR. The first-run steps
(`.dev.vars`, then `pnpm db:migrate:local`) live in
[the README](../README.md#run-locally). Do not skip the migrations: the dev
server starts without them, but the local D1 stays empty and every API route
answers `500` (`Failed query: … from "instance_settings"`).

`wrangler dev` cannot bundle this Worker. Wrangler bundles `main` from
`wrangler.jsonc` (`apps/web/src/server.ts`) with esbuild, while TanStack Start
resolves three of its entry specifiers through Vite only:
`@tanstack/start-server-core`'s `createStartHandler` imports
`#tanstack-router-entry`, `#tanstack-start-entry` and
`#tanstack-start-plugin-adapters`, and `@tanstack/start-plugin-core` binds them
in `resolve.alias` (`src/constants.ts`, `src/vite/planning.ts`), the last one to
a virtual module (`src/vite/createVirtualModule.ts`). esbuild resolves `#…`
through the `imports` map of the package that holds the importing file
(`@tanstack/start-server-core/package.json`), which does not declare them, so the
build stops with `Could not resolve "#tanstack-router-entry"`. Do not add esbuild
aliases for those specifiers: they are the plugin's entry plan, and
`#tanstack-start-plugin-adapters` is a virtual module no other bundler can
produce.

Production takes the other path: `vite build` bundles the Worker into
`dist/server/index.js` and writes a `dist/server/wrangler.json` that is
`no_bundle: true`, and `pnpm run deploy` ships that config. Running
`wrangler dev -c dist/server/wrangler.json` locally does start, but it persists to
its own `dist/server/.wrangler/state` — an empty D1 — and has no HMR: use it to
reproduce a production build, not to develop.
