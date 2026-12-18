<!-- BEGIN:turborepo-agent-rules -->

# This is NOT the Turborepo you know

Turborepo configuration, task behavior, and CLI commands can vary between installed versions and may differ from your training data. Resolve the `turbo` package from this file's directory or relevant workspace; in monorepos, it may not be visible from the repository root. For example, run `node -p "require.resolve('turbo/package.json')"` from a workspace that depends on `turbo`.

Read `docs/README.md` inside that installed package first, then read the relevant pages from its `docs/` directory before changing Turborepo configuration or commands. Heed deprecation notices. These bundled docs match the installed package version and are available without network access.

This block is written and re-added by `turbo` before repository-scoped commands when an AI agent is detected. In the Turborepo source repository, its template is defined in `crates/turborepo-cli/src/cli/agent_guidance.rs`. Removing the managed block while updates are enabled means a later qualifying invocation will add it again. Set `"agentGuidance": true` in the root `turbo.json` or `turbo.jsonc` to opt in; this does not remove an existing block. Keep the block committed with your work to avoid an uncommitted change on the next agent invocation.
<!-- END:turborepo-agent-rules -->

Always use the skill ponytail

# CZFinance — agent rules

## Invariants

- **Money** is integer cents (`amount_cents`), always positive; `type` carries the sign. Convert with `toCents`/`fromCents` from `apps/api/src/shared/money.ts`. Cents for every currency, not ISO minor units: ICU reports 0 digits for COP.
- **Ownership:** every query on user data filters by `userId`, taken only from the session (`requireSession`) or the MCP token's `sub`.
- **Tokens** (palette, type, space, radius, cut, motion) belong to `@cozardev/tokens`. Change them in that package's repository, publish, then bump the version here; the steps are in [DESIGN.md](./DESIGN.md). `styles.css` only maps tokens to Tailwind and holds the money colors (`--income`, `--expense`): no interim copy of a token "until the package ships it".
- **Balances** are computed, never stored (design D1); editing one inserts a `balance_adjustment` (D2). Transfers and adjustments are never income or expense (D3).

## Read before

- Writing code, adding a feature, adding a user-facing string, editing a generated file, or a commit the size hook refused: [CODING_STANDARDS.md](./CODING_STANDARDS.md).
- Placing a file, importing across features, deriving a balance or a source, or changing `turbo.json`: [docs/architecture.md](./docs/architecture.md), and what each feature folder owns: [docs/features.md](./docs/features.md).
- Writing an MCP tool, changing the OAuth flow, or creating the auth instance: [docs/mcp.md](./docs/mcp.md).
- Naming a domain noun: [GLOSSARY.md](./GLOSSARY.md).
- Building UI: [DESIGN.md](./DESIGN.md) for how the app uses the tokens (their values are in `@cozardev/tokens`), the layout and the shell, [docs/components.md](./docs/components.md) for the component catalogue, and [docs/screens.md](./docs/screens.md) for what a route holds.
- Changing the data model or a design decision (D1–D16): [the domain design](./docs/plans/2026-10-18-finance-domain-design.md).
- Choosing what to build next: the GitHub issues, as [How work flows](#how-work-flows) says.
- Changing something upstream does not have, or syncing from upstream: [docs/fork.md](./docs/fork.md), which lists every divergence and its upstream status.
- **Keeping [docs/fork.md](./docs/fork.md) true is part of the change, not a later chore:** a pull request that adds, changes or drops something upstream does not have adds, changes or drops its row in the index and its entry under `docs/divergences/` in the same pull request. `git diff upstream/develop develop` decides what is a divergence; `git log` alone does not.

## How work flows

- **The backlog is the [GitHub issues](https://github.com/dcozargrafia/czfinance/issues).** The priority label sets the order: `P0 now`, then `P1 next`, then `P3 opportunistic` when touching that area; `P2 after redesign` waits for the overview redesign. Inside a label, the lowest number first. The type label says what it is: `enhancement`, `bug`, `documentation`, `chore`.
- **Closed `wontfix` issues are decisions against.** Read them before proposing something (`gh issue list --state closed --label wontfix`); reopen one only with a new reason.
- **No issue, no work.** A new idea or bug becomes an issue first, from the template (What, Why, Notes, Done when), with one priority and one type label. A feature big enough for a spec still gets `odd/tasks/<feature>.md`, linked from its issue.
- **One issue, one branch, one pull request.** Branch from `develop` as `<type>/<number>-<slug>` (`feat/55-due-bill-push`, `fix/…`, `docs/…`, `chore/…`), and put `Closes #<number>` in the pull request. `main` is the default branch, so merging into `develop` does not close the issue by itself: whoever merges closes it with a comment naming the pull request. A release pull request lists the issues it ships.

## Parallel work

One checkout is the default. Several agents can work in the same tree at once when their files are disjoint;
the parent commits. Use a worktree **only** when the work would collide or must not mix: the same file, an
experiment to throw away, or a long feature that must leave the working tree alone.

- Two Pi sessions running in the same checkout make Engram writes fail closed: both register an
  active session for the same project and directory, so a `mem_save` without an explicit session is
  rejected. Work in `.worktrees/<feature>` instead, or set an explicit session.
- `git worktree add .worktrees/<feature> -b <branch>` — always inside `.worktrees/`, which is gitignored. One
  branch per worktree; the agent commits on it and the parent merges. A checkout outside the repo is denied by
  the sandbox, so do not put a worktree beside the repository.
- A fresh worktree has no `node_modules`. Once, with full sandbox access:
  `pnpm install --frozen-lockfile --offline --store-dir "$env:LOCALAPPDATA\pnpm\store"`, then
  `pnpm --filter @dqfinance/i18n build` (the paraglide output is gitignored, so `tsc` fails without it).
  After that it runs sandboxed: `node <file>.test.ts`, `node ../../node_modules/typescript/bin/tsc --noEmit`.
- Install one worktree at a time; pnpm serializes on a store lock.
- `git config core.longpaths true` is required to remove a worktree later: the `node_modules` paths pass 260.
- Remove it with `git worktree remove --force .worktrees/<feature>`; the branch stays.

## Memory

Close a task that produced a durable finding with `mem_save`, not with a chat summary. A durable
finding is a decision and its rationale, a non-obvious root cause, a real constraint, or pending work
needed to resume. Use `mem_search` first and `mem_update` on the same `topic_key` instead of a
duplicate. Never save task steps, diffs, or progress.

## Before you finish

`pnpm check-types && pnpm test && pnpm build` from the root must pass.

On Node 24, `pnpm test` reports one failure that is not a code defect: `apps/api/src/features/push/send-push.test.ts` mocks `console.error` to count logged failures, and Node emits `ExperimentalWarning: SQLite is an experimental feature` through that same channel, so the count is 2 instead of 1. The warning is a property of the runtime, not of the test subject: `send-push.ts`, its test and its helpers match upstream byte for byte. Run `NODE_OPTIONS=--no-warnings pnpm test` to get the real result (806 passing, 0 failing at 0.2.0: 635 api, 123 api vitest, 40 web, 8 scripts); anything else that fails there is a genuine regression.

A layout change is not verified by types and tests alone: render it and read the screenshot with **agent-browser** before claiming it works. When the local Workers runtime cannot start, use the mock harness documented under `## Validation` in [odd/tasks/dashboard-distribution.md](./odd/tasks/dashboard-distribution.md) (gitignored; recreate it in a fresh checkout).
