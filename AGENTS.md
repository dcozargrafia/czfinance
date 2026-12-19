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
- **Tokens** (palette, type, space, radius, cut, motion) belong to `@cozardev/tokens`. Change them in that package's repository, publish, then bump the version here; the steps are in [DESIGN.md](./DESIGN.md). `styles.css` only maps tokens to Tailwind and holds the money colors (`--income`, `--expense`).
- **Balances** are computed, never stored (design D1); editing one inserts a `balance_adjustment` (D2). Transfers, adjustments and excluded movements are never income or expense (D3).

## Read before

- Writing code, adding a feature, adding a user-facing string, editing a generated file, or a commit the size hook refused: [CODING_STANDARDS.md](./CODING_STANDARDS.md).
- Placing a file, importing across features, deriving a balance or a source, creating the auth instance, adding work to the cron, or changing `turbo.json`: [docs/architecture.md](./docs/architecture.md), and what each feature folder owns: [docs/features.md](./docs/features.md).
- Writing an MCP tool or changing the OAuth flow: [docs/mcp.md](./docs/mcp.md).
- Naming a domain noun: [GLOSSARY.md](./GLOSSARY.md).
- Building UI: [DESIGN.md](./DESIGN.md) for how the app uses the tokens, the layout and the shell, [docs/components.md](./docs/components.md) for the component catalogue, and [docs/screens.md](./docs/screens.md) for what a route holds.
- Changing the data model or a design decision (D1–D16): [docs/domain.md](./docs/domain.md).
- Branching, merging, releasing, deploying or rolling back: [docs/git-and-deploy.md](./docs/git-and-deploy.md).
- Taking a fix from upstream or proposing one back: [docs/upstream.md](./docs/upstream.md).

## How work flows

- **The backlog is the [GitHub issues](https://github.com/dcozargrafia/czfinance/issues).** The priority label sets the order: `P0 now`, then `P1 next`, then `P3 opportunistic` when touching that area; `P2 after redesign` waits for the overview redesign. Inside a label, the lowest number first. The type label says what it is: `enhancement`, `bug`, `documentation`, `chore`.
- **Closed `wontfix` issues are decisions against.** Read them before proposing something (`gh issue list --state closed --label wontfix`); reopen one only with a new reason.
- **No issue, no work.** A new idea or bug becomes an issue first, from the template (What, Why, Notes, Done when), with one priority and one type label. A feature big enough for a spec keeps it in its issue.
- **One issue, one branch, one pull request.** Branch from `develop` as `<type>/<number>-<slug>` (`feat/55-due-bill-push`, `fix/…`, `docs/…`, `chore/…`), and put `Closes #<number>` in the pull request. `main` is the default branch, so merging into `develop` does not close the issue by itself: whoever merges closes it with a comment naming the pull request.

## Parallel work

One checkout is the default; agents whose files are disjoint can share it. Use a worktree only when the work would collide or must stay apart: the same file, an experiment to throw away, or a long feature that must leave the working tree alone.

- Create it inside the gitignored `.worktrees/`: `git worktree add .worktrees/<number>-<slug> -b <type>/<number>-<slug>`. One branch per worktree.
- A fresh worktree has no `node_modules`: run `pnpm install --frozen-lockfile --offline`, then `pnpm --filter @dqfinance/i18n build` (the Paraglide output is gitignored, so `tsc` fails without it). Install one worktree at a time; pnpm serializes on its store lock.
- When its pull request merges, stop any server it started, then `git worktree remove --force .worktrees/<name>`.

## Memory

With Engram available, close a task that produced a durable finding with `mem_save`: a decision and its rationale, a non-obvious root cause, a real constraint, or pending work needed to resume. Search first and update the same `topic_key` instead of saving a duplicate. Task steps, diffs and progress stay out.

## Before you finish

`pnpm check-types && pnpm test && pnpm build` from the root must pass. On Node 24, `pnpm test` shows one known failure in `apps/api/src/features/push/send-push.test.ts`: it counts `console.error` calls, and Node's `ExperimentalWarning: SQLite is an experimental feature` goes through the same channel. `NODE_OPTIONS=--no-warnings pnpm test` gives the real result (1,195 passing at 0.8.0); any other failure there is a regression.

A layout change is verified by rendering it: run `pnpm dev`, open the page at 390 px and 1440 px, and read the screenshot before claiming it works.
