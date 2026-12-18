# Where this fork leaves upstream

This fork, [dcozargrafia/czfinance](https://github.com/dcozargrafia/czfinance), tracks [diegoquinfa/dqfinance](https://github.com/diegoquinfa/dqfinance) as `upstream`. This file lists every place where `develop` no longer matches `upstream/develop`, so a sync from upstream, or a pull request back to it, starts from a known list.

**Standing:** CZFinance is its own product that started as a fork. Upstream is a read-only reference: we take from it a defect fix or a security fix that matters to this instance, and nothing else, and never to stay level with it. No sync runs on a schedule, and parity is not a goal. `upstream` stays configured so that this file can still be refreshed and so that anything worth proposing back has a route.

**Rule:** a divergence is a difference in **content**, not a commit upstream happens not to have. Every actual difference gets a row; a change with no row is a bug in this document.

Checked against `upstream/develop` at `b342114`, on 2026-12-10: 159 files, 32,606 added lines and 535 removed. 107 of them are one feature, D6.

How to refresh this file, send a change back upstream and keep merges cheap: [fork-workflow.md](./fork-workflow.md).

## Divergences

Each divergence has a row here and its full entry under [`docs/divergences/`](./divergences/): the files it touches, its commits, why it exists and what to do with it upstream. Add or change a row here **and** its `## D<number>` section in the area file its row links to.

| # | What | Our commits | Area | Entry |
| --- | --- | --- | --- | --- |
| D1 | A throttled session read no longer signs the user out | `ac9eb02` (PR #9) | Small local choices | [D1](./divergences/small.md#d1) |
| D2 | Local notes in `AGENTS.md` | `266cf3f` (dual Pi sessions and `mem_save`), `3921dcb` (Node 24 sqlite warning) | Small local choices | [D2](./divergences/small.md#d2) |
| D3 | This fork's branch protection and how pull requests land | `8e73a3d` (the protection enabled on `main`), `5def609` (stacked pull requests land through `develop`) | Small local choices | [D3](./divergences/small.md#d3) |
| D4 | Gentle Graph artifacts ignored | `b49e123` | Small local choices | [D4](./divergences/small.md#d4) |
| D5 | The pre-commit hook is executable | `1f11c14` | Small local choices | [D5](./divergences/small.md#d5) |
| D6 | Bank sync with each user's own Enable Banking credentials | `feat/enable-banking-byo` (PR #10), plus the D1-limit hotfix `71ef77c` (PR #13) | Bank sync | [D6](./divergences/bank-sync.md#d6) |
| D7 | The cozar design system: tokens from `@cozardev/tokens` and the system traits | `7819a9b`, `a2a553f` (branch `feat/cozar-tokens`); the traits on `feat/cozar-traits`; the 0.1.1 bump and the docs rule on `chore/tokens-0-1-1` | Design system, brand and this register | [D7](./divergences/design-system.md#d7) |
| D8 | The product is called CZFinance and carries the cozar logo | PRs #19, #20 and #21 (`673a360`, `8a2e999`, `db69cd7`, `7af0c1b`, `e09ea1c`, `178ca28`, `80cd317`, `2621334`, `b1bfb4c`, `38a8cf8`, `a271a9f`), then `eeed7c2` and `9c74b00` | Design system, brand and this register | [D8](./divergences/design-system.md#d8) |
| D9 | The divergence register and the rule that a divergence gets a row | `be9de94` (the table), `5d0d8ed` (the template and the rule) | Design system, brand and this register | [D9](./divergences/design-system.md#d9) |
| D10 | Convert a recorded movement or an inbox row into a transfer, with Undo | `4db9086` (the API, the migration and the catalogs), `255b4fb` (the two MCP tools), and this branch's web and bank-inbox commits, still uncommitted when this row was written | Transfers and set aside | [D10](./divergences/transfers.md#d10) |
| D11 | A recurring transfer between the user's own accounts | `8fe1182` `8877c24` `351fbbd` `5c48106` `276ff5b` `013789e` `746f7ba` `5465692` `1a79400` `74b6ce4` | Transfers and set aside | [D11](./divergences/transfers.md#d11) |
| D12 | "Disponible" is patrimonio minus what is set aside | `6384893`, `2e7a0f7`, `29e9ad4`, `2dd0241` | Transfers and set aside | [D12](./divergences/transfers.md#d12) |
| D13 | Spending by category for one calendar month | `feat/category-spending` | Reports, categories and excluded movements | [D13](./divergences/reports.md#d13) |
| D14 | Bank inbox categories suggested from accepted history | `feat/bank-inbox-categories` (`6322ebf`, `5c3f5fa`, `1edc2f8` and this branch's web and docs commits) | Reports, categories and excluded movements | [D14](./divergences/reports.md#d14) |
| D15 | A movement marked "No cuenta" keeps its balance; no report counts it | this branch | Reports, categories and excluded movements | [D15](./divergences/reports.md#d15) |
| D16 | The pre-commit size check is two-tiered: code keeps 5,000 tokens, `*.md` and the root `design/` get 12,000 | this branch | Small local choices | [D16](./divergences/small.md#d16) |
| D17 | The overview redesign: the forecast to `/calendar`, safe-to-spend to `/budgets`, net worth to `/accounts`, the period reduced to the month and the new Gastos block | this branch (`feat/overview-redesign`) | Web UI and screens | [D17](./divergences/ui.md#d17) |
| D18 | The design canvas: `design/system.md` and `design/system.html` tracked, the `design/*/` artboard folders ignored | `a6b8670` (this branch) | Web UI and screens | [D18](./divergences/ui.md#d18) |
| D19 | A Web App Manifest makes the web app installable (#52) | this branch (`feat/52-web-app-manifest`) | Small local choices | [D19](./divergences/small.md#d19) |
| D20 | One TypeScript version across the monorepo: `apps/web` pinned on `7.0.2` like the root and `apps/api` (#53) | this branch (`chore/53-one-typescript-version`) | Small local choices | [D20](./divergences/small.md#d20) |
| D21 | Due recurring expenses and transfers are announced by web push too, once per due date per channel (#55) | this branch (`feat/55-due-bill-push`) | Small local choices | [D21](./divergences/small.md#d21) |
| D22 | Contacts learned for the bank inbox and the CSV import preview, with a one-click create from the counterparty name (#79) | this branch (`feat/79-inbox-contacts`) | Reports, categories and excluded movements | [D22](./divergences/reports.md#d22) |
| D23 | Push unavailable: iOS shows the Add to Home Screen steps, a Worker without VAPID keys is named as a server problem, Brave gets its hint (#81) | this branch (`feat/81-push-messages`) | Web UI and screens | [D23](./divergences/ui.md#d23) |
| D24 | A faster new-movement form: preselects the last source used on the device and that source's most-used category, and folds the optional fields under "More details" (#56) | this branch (`feat/56-quick-movement-form`) | Web UI and screens | [D24](./divergences/ui.md#d24) |
| D25 | A push announces a budget once when an expense makes its category cross 80% or 100% of the month (#57) | this branch (`feat/57-budget-alerts`) | Reports, categories and excluded movements | [D25](./divergences/reports.md#d25) |
| D26 | Export all my data and delete my account (#58) | `c0388d3` (export), `d2ba67c` (shared owned-rows delete), `1740401` (delete account), plus this branch's web, catalog and docs commit | Small local choices | [D26](./divergences/small.md#d26) |
>>>>>>> fe14bfc (feat(web): export data and delete the account from Settings)
| D27 | Detected subscriptions: repeated unlinked charges are listed on /recurring as "Is this a subscription?", can be dismissed for good, and converted into a recurring expense that links the past movements (#59) | this branch (`feat/59-detect-subscriptions`) | Web UI and screens | [D27](./divergences/ui.md#d27) |

## Already settled

Listed so nobody re-proposes or re-merges them. None of these is a divergence today — where their files differ, it is through the rows above — but they got there in three different ways, and the difference matters when planning the next one:

**Landed upstream from this fork** — the route works, it has been walked twice:

- The light theme with its two-palette token layer (`c080fb8` here, `6665939` upstream, merged as upstream PR #54 from `dcozargrafia/feat/light-theme`).
- The invite guards: capped uses under concurrent sign-ups and the role-change check (upstream PR #56 from `dcozargrafia/fix/superadmin-invite-guards`, `d1d52c1`).

**Upstream's own version, which we adopted** — not ours, and a reminder that building something here does not mean building it differently:

- Invite-gated sign-up and the removal of the guest demo. Upstream shipped its own admin console and registration modes (`b2dda01`, merged in `fcf96f0`), and the realignment `bb7b564` replaced this fork's auth-side version with it.

**Dropped here** — a divergence that stopped being one because we gave it up:

- The Spain Spanish copy of the catalog (`6ab8f39`). The realignment `bb7b564` overwrote it with upstream's neutral Spanish, so what the catalogs add now is D6's keys, D7's words and D8's name, not the copy. Re-applying it means a new decision and a new proposal, not a merge.

