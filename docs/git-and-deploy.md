# Git and deploy

`main` is production. `develop` is where work meets before production. GitHub
Actions checks every pull request and deploys `main`.

```mermaid
flowchart LR
  F["feat/… fix/…"] -->|PR + check| D[develop]
  D -->|"chore/release-… PR + check"| M[main]
  M -->|push| P["Bookmark → D1 migrations → Worker → check"]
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

`deploy-production` rebuilds, then runs these steps in the `production` environment
(the logic is in `scripts/production-deploy.mjs`):

1. **Record the restore point.** Writes the database bookmark and the live Worker version to the run's summary, with the commands to go back. Without a bookmark it stops, and nothing is migrated.
2. **Migrate the database**, `wrangler d1 migrations apply DB --remote`.
3. **Deploy the Worker**, `wrangler deploy`.
4. **Check that the app answers on workers.dev.** Up to about two minutes; it needs three healthy rounds in a row. It never rolls anything back.

If any of them fails, the last step writes in the summary what state production is in.
Steps 2 and 3 are the two halves of `pnpm run deploy`, the manual path, which records
no bookmark and checks nothing.

The job is serialised by its own concurrency group: two merges never deploy at the
same time and a running deploy is never cancelled.

What a green check means, and what it does not:

- `/api/auth-config` answered with its JSON, which reads two tables, and `/` answered with a page. No other screen, table or sign-in was tried.
- It asks the `*.workers.dev` address wrangler reports: the same Worker and database as the custom domain, but **the custom domain itself is not checked**, because it lives only in the dashboard. Turning `workers_dev` off makes the step fail.
- Right after a deploy a Cloudflare location can still serve the previous version, and the answer does not say which version it came from. The ten-second wait and the three rounds make a false green unlikely, not impossible.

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

## Recovering production

Nothing goes back by itself: the maintainer runs these commands, signed in with
`wrangler login`. Open the failed run in GitHub Actions first. Its summary has the
**bookmark**, the **Worker version** and what state production is in.

| What the run says | What to do |
| --- | --- |
| Nothing was migrated or deployed | Nothing to recover. Fix the cause and run it again. |
| The migrations stopped halfway | The previous Worker is live. The failed migration was undone; the ones before it in the same deploy stay. If the app works, leave the database alone and fix the migration. If not, [restore the database](#2-restore-the-database), without the rollback. |
| Migrated, but the Worker deploy failed | Usually the previous Worker is live **on the new schema**: compare `wrangler deployments status` with the summary. If the app works, fix the cause and deploy again. If not, restore the database. If the new version is live, only a trigger such as the cron failed: treat it as the next row. |
| Migrated and deployed, but not answering | Open the app: the check may have been unlucky. If it is broken, [roll back the Worker](#1-roll-back-the-worker), and restore the database only if the next section says so. |

### Is the Worker enough?

**Roll back only the Worker** when the migration kept the data and the previous
version works with the new schema, for example a new column or table. Nothing is lost.

**Restore the database too** when the migration deleted or damaged data, or the
previous version fails on the new schema (a column or table it uses is gone).

Then in this order: **Worker first, database second.** A Worker that stays broken
keeps writing. With the database restored first, the broken version would write on the
restored data, and that damage would stay. With the Worker first, the restore erases
whatever was written in between.

### 1. Roll back the Worker

```bash
pnpm --filter @dqfinance/web exec wrangler rollback <version-id> --name dqfinance
```

It takes a **version** id, not a deployment id. A version carries its code, assets,
bindings and secrets, and Cloudflare limits which ones you can go back to:

- One of the 100 most recent. Versions older than 30 days can be deleted.
- Not when an R2 bucket, KV namespace or queue it is bound to no longer exists, or across a Durable Object class change.
- If a secret changed since that version, wrangler lists it and asks. Going back brings the **old value** back: say yes only if that value still works. With an old `BANK_CREDENTIALS_KEY`, the bank keys saved since cannot be read; with an old `BETTER_AUTH_SECRET`, expect to sign in again.
- The cron schedule and the domains are not part of a version: they stay as the last deploy left them.

### 2. Restore the database

```bash
pnpm --filter @dqfinance/web exec wrangler d1 time-travel restore dqfinance-db --bookmark=<bookmark>
```

> **From a script or an agent there is no question first.** In a terminal the command asks
> before it restores; without one, it answers "yes" by itself and restores.

It overwrites the database in place and cancels the queries in flight. **Copy the
"previous bookmark" it prints**: it is the only easy way to undo it. Bookmarks last 30
days on Workers Paid (7 on Free). Without the run's bookmark, use
`--timestamp=<time just before the deploy, such as 2026-12-30T10:15:00Z>` instead.

**What is lost, or comes back.** The whole database returns to that moment:

- Lost: everything written since, such as movements, new accounts, sessions and the permissions given to agents.
- Back again: what was deleted or revoked since, such as closed sessions, revoked agent permissions, old passwords and **deleted user accounts**. Repeat those deletions and revocations.
- **R2 does not go back.** A document uploaded since stays in the bucket with no row, invisible. A document deleted since has its row back but no file, and its download answers 404.
- Emails, pushes and webhooks already sent stay sent, but the app forgets it: some reminders can go out twice.

**The cron** (13:17 UTC) writes too: it deletes old guests, syncs banks and marks
reminders as sent. Its writes between the two commands are erased like any other, so
the order above still holds, but what it announced can be announced again. If it is
about to run, finish both commands before it, or wait until it ends.

### 3. Fix `main` before the next deploy

The list of applied migrations (`d1_migrations`) is a table of the same database, so a
restore takes it back too: the bad migration is **pending again**, and the next push to
`main`, or a manual run, applies it again. Merge nothing else into `main` until it is fixed.

- **Restored the database:** correct or remove the bad migration in a [hotfix](#hotfix). Local databases that already applied it must be recreated.
- **Only rolled back the Worker:** the migration stays applied. Revert the code but keep its file, and correct the schema with a new migration. The next deploy ships whatever `main` holds, so the revert must land first.

### Undoing a restore

Restore again, to the previous bookmark that the first restore printed:

```bash
pnpm --filter @dqfinance/web exec wrangler d1 time-travel restore dqfinance-db --bookmark=<previous-bookmark>
```

The database returns to the moment before the restore, bad migration included, and what
was written after the restore is lost.

### Rehearsal

Done once, on 2026-12-30 with wrangler 4.151.1, on a throwaway D1 database with the 43
migrations and one row. A bad migration changed the row and dropped a table. Restoring
the bookmark brought both back in 2.2 s and left the migration pending again; undoing
the restore took 2.5 s and brought the damage back.

Those times are no promise for production: the database was almost empty and had no
traffic. **Not rehearsed:** rolling back the Worker, and the order of the two commands
while the app is writing.

## An exploitable flaw

It gets no issue, because issues are public (the rule is in [AGENTS.md](../AGENTS.md), under How work flows). Its record is a **draft security advisory** of this repository, which only the maintainer and the collaborators can see.

**The flaws still open**, for a session that starts from nothing:

```bash
gh api --paginate 'repos/dcozargrafia/czfinance/security-advisories?per_page=100' \
  --jq '.[] | select(.state == "draft" or .state == "triage") | [.ghsa_id, .state, .severity, .summary] | @tsv'
```

`triage` is a report sent by someone from outside, through GitHub's private reporting: the maintainer accepts it or closes it.

1. **Record it** once the maintainer has seen the finding and said yes. Write the JSON in a temporary folder outside the repository, and delete it afterwards. The description says where the flaw is, how it is exploited, the proof and the fix proposed.

   ```json
   {
     "summary": "<what an attacker gets, in one line>",
     "description": "<Markdown>",
     "severity": "<critical | high | medium | low>",
     "vulnerabilities": [{ "package": { "ecosystem": "other", "name": "czfinance" } }]
   }
   ```

   ```bash
   gh api -X POST repos/dcozargrafia/czfinance/security-advisories --input <file> --jq '.ghsa_id, .state'
   ```

2. **Fix it** on a branch with a neutral name. Nothing public carries the `GHSA-…` id: not the branch, the commits, the pull request or the changelog. GitHub's *temporary private fork* is not used, because no CI runs in it.
3. **Close it** once the fix is deployed, so the list holds only what is open:

   ```bash
   gh api -X PATCH repos/dcozargrafia/czfinance/security-advisories/<ghsa_id> -f state=closed --jq .state
   ```

> **Closing is not publishing.** `state=published`, or *Publish advisory* on the web, shows the flaw to everyone. Only the maintainer does that, and never before the fix is deployed.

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
