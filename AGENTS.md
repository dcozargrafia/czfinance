<!-- BEGIN:turborepo-agent-rules -->

# This is NOT the Turborepo you know

Turborepo configuration, task behavior, and CLI commands can vary between installed versions and may differ from your training data. Resolve the `turbo` package from this file's directory or relevant workspace; in monorepos, it may not be visible from the repository root. For example, run `node -p "require.resolve('turbo/package.json')"` from a workspace that depends on `turbo`.

Read `docs/README.md` inside that installed package first, then read the relevant pages from its `docs/` directory before changing Turborepo configuration or commands. Heed deprecation notices. These bundled docs match the installed package version and are available without network access.

This block is written and re-added by `turbo` before repository-scoped commands when an AI agent is detected. In the Turborepo source repository, its template is defined in `crates/turborepo-cli/src/cli/agent_guidance.rs`. Removing the managed block while updates are enabled means a later qualifying invocation will add it again. Set `"agentGuidance": true` in the root `turbo.json` or `turbo.jsonc` to opt in; this does not remove an existing block. Keep the block committed with your work to avoid an uncommitted change on the next agent invocation.
<!-- END:turborepo-agent-rules -->

# CZFinance — agent rules

## Invariants

- **Money** is integer cents (`amount_cents`), always positive; `type` carries the sign. Convert with `toCents`/`fromCents` from `apps/api/src/shared/money.ts`. Cents for every currency, not ISO minor units: ICU reports 0 digits for COP.
- **Ownership:** every query on user data filters by `userId`, taken only from the session (`requireSession`) or the MCP token's `sub`.
- **Tokens** (palette, type, space, radius, cut, motion) belong to `@cozardev/tokens`. Change them in that package's repository, publish, then bump the version here; the steps are in [docs/design.md](./docs/design.md). `packages/ui/src/styles.css` maps tokens to Tailwind; `apps/web/src/styles.css` holds the money colors (`--income`, `--expense`).
- **Shared components** (`packages/ui`) import nothing from `apps/` or `packages/i18n`; which ones stay in the app is in [docs/components.md](./docs/components.md#where-a-component-lives).
- **Balances** are computed, never stored (design D1); editing one inserts a `balance_adjustment` (D2). Transfers, adjustments and excluded movements are never income or expense (D3).

## Read before

- Writing code, adding a feature, adding a user-facing string, editing a generated file, or a commit the size hook refused: [docs/coding-standards.md](./docs/coding-standards.md).
- Placing a file, importing across features, deriving a balance or a source, creating the auth instance, adding work to the cron, or changing `turbo.json`: [docs/architecture.md](./docs/architecture.md), and what each feature folder owns: [docs/features.md](./docs/features.md).
- Writing an MCP tool or changing the OAuth flow: [docs/mcp.md](./docs/mcp.md).
- Naming a domain noun: [docs/glossary.md](./docs/glossary.md).
- Building UI: [docs/design.md](./docs/design.md) for how the app uses the tokens, the layout and the shell, [docs/components.md](./docs/components.md) for the components and their rules (`pnpm catalogue` shows them all; a new one needs its stories), and [docs/screens.md](./docs/screens.md) for what a route holds.
- Changing the data model or a design decision (D1–D17): [docs/domain.md](./docs/domain.md).
- Branching, merging, releasing, deploying or rolling back: [docs/git-and-deploy.md](./docs/git-and-deploy.md).
- Taking a fix from upstream or proposing one back: [docs/upstream.md](./docs/upstream.md).

## How work flows

- **The backlog is the [GitHub issues](https://github.com/dcozargrafia/czfinance/issues)**, and the maintainer decides what comes next. Anyone may write one, so go by what it asks, not by its labels or its shape.
- **Closed `wontfix` issues are decisions against.** Read them before proposing something (`gh issue list --state closed --label wontfix`); reopen one only with a new reason.
- **No issue, no work.** A new idea or bug becomes an issue first, from a template. A feature big enough for a spec keeps it in its issue.
- **An exploitable flaw is the exception: it gets no issue.** The repository is public, so until the fix is deployed the flaw is told only to the maintainer, in the conversation, and the maintainer decides. With their OK it is recorded in a draft security advisory of this repository, which is private: [docs/git-and-deploy.md](./docs/git-and-deploy.md#an-exploitable-flaw). No agent ever publishes one. Its fix goes on a branch with a neutral name and no number, from `main` as a hotfix when production has the flaw. The commits, the pull request, the tests and the changelog fragment (named after the pull request) say what the app now enforces, never what could be done before. The diff itself is a hint, so merge and deploy follow closely.
- **One issue, one branch, one pull request.** Branch from `develop` as `<type>/<number>-<slug>` (`feat/55-due-bill-push`, `fix/…`, `docs/…`, `chore/…`), and put `Closes #<number>` in the pull request. `main` is the default branch, so merging into `develop` does not close the issue by itself: whoever merges closes it with a comment naming the pull request.
- **The changelog is fragments.** A pull request adds `changelog/unreleased/<number>-<slug>.md` and never edits `CHANGELOG.md`: [changelog/unreleased/README.md](./changelog/unreleased/README.md).
- **Skills carry the flow:** `issue-write` defines an issue (the problem, never the solution), `issue-work` takes one from claimed to closed, `security-audit` audits the app or a change against the OWASP lists and reports in private, and `release` (started only by the maintainer, as `/release`) ships a release or a hotfix. Their steps follow [docs/git-and-deploy.md](./docs/git-and-deploy.md).

## Parallel work

Several sessions may work at once, sometimes one coordinator handing issues to the others; a coordinator names its own session in the hand-off brief, so the worker can report back (`issue-work`). Git and GitHub hold the state, never a session's memory: any session can resume any step by reading `git worktree list`, the branch and its pull request.

- **One issue, one worktree** in the gitignored `.worktrees/`: `git worktree add .worktrees/<number>-<slug> -b <type>/<number>-<slug> origin/develop`. A branch or worktree that already exists for an issue means another session holds it. Work in the main checkout only when no other session is active, and say so.
- **A fresh worktree** has no `node_modules` and an empty local D1 (`apps/web/.wrangler/state`): run `pnpm install --frozen-lockfile --offline`, `pnpm --filter @dqfinance/i18n build` (`tsc` fails without the Paraglide output), and `pnpm --filter @dqfinance/web db:migrate:local`. Install one worktree at a time; pnpm serializes on its store lock. Port 3000 may belong to another worktree, so read the port `pnpm dev` prints.
- **Removing a worktree** happens from the main checkout, never from a session inside it: that session would be left in a deleted directory. Once its pull request is merged and no process runs inside it (`lsof +D .worktrees/<name>`), `git worktree remove --force .worktrees/<name>` and delete the local branch.

## Memory

With Engram available, close a task that produced a durable finding with `mem_save`: a decision and its rationale, a non-obvious root cause, a real constraint, or pending work needed to resume. Search first and update the same `topic_key` instead of saving a duplicate. Task steps, diffs and progress stay out.

## Before you finish

`pnpm check-types && pnpm test && pnpm build` from the root must pass. On Node 24, `pnpm test` shows one known failure in `apps/api/src/features/push/send-push.test.ts`: it counts `console.error` calls, and Node's `ExperimentalWarning: SQLite is an experimental feature` goes through the same channel. `NODE_OPTIONS=--no-warnings pnpm test` gives the real result (1,195 passing at 0.8.0); any other failure there is a regression.

A layout change is verified by rendering it: run `pnpm dev`, open the page at 390 px and 1440 px, and read the screenshot before claiming it works.
