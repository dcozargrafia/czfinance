# Where this fork leaves upstream

This fork, [dcozargrafia/czfinance](https://github.com/dcozargrafia/czfinance), tracks [diegoquinfa/dqfinance](https://github.com/diegoquinfa/dqfinance) as `upstream`. This file lists every place where `develop` no longer matches `upstream/develop`, so a sync from upstream, or a pull request back to it, starts from a known list.

**Standing:** CZFinance is its own product that started as a fork. Upstream is a read-only reference: we take from it a defect fix or a security fix that matters to this instance, and nothing else, and never to stay level with it. No sync runs on a schedule, and parity is not a goal. `upstream` stays configured so that this file can still be refreshed and so that anything worth proposing back has a route.

**Rule:** a divergence is a difference in **content**, not a commit upstream happens not to have. Every actual difference gets a row; a change with no row is a bug in this document.

Checked against `upstream/develop` at `b342114`, on 2026-12-10: 159 files, 32,606 added lines and 535 removed. 107 of them are one feature, D6.

## How to refresh this file

```sh
git fetch upstream
git diff --stat upstream/develop develop   # what actually differs: the source of truth
git log --oneline upstream/develop..develop <path>   # which of our commits carried it
git range-diff upstream/develop~5..upstream/develop develop~5..develop
```

`git log upstream/develop..develop` alone is **not** the answer, and this file's first version got it wrong: a change can land upstream through a cherry-pick, a squash or a merge from `main`, so our commit stays unreachable by hash while its content is already there. `git diff` decides; `git log` only explains.

If a row's paths stop showing in the diff, upstream took it (or we dropped it): delete the row. If a new path appears, add the row before opening the pull request that introduces it.

Who keeps this true: whoever opens the pull request. `AGENTS.md` and `CODING_STANDARDS.md` make it part of the change, and `.github/pull_request_template.md` asks for it on every pull request, so neither an agent nor a person has to remember this file exists.

## Divergences

| # | What | Files | Our commits | Why | Upstream |
| --- | --- | --- | --- | --- | --- |
| D1 | A throttled session read no longer signs the user out | `apps/api/src/features/auth/auth.ts`, `apps/api/src/features/auth/rate-limit.test.ts`, `apps/web/src/features/settings/session-guard.ts`, `apps/web/src/test/session-guard.test.tsx`, and the two docs that claimed the limiter was in memory: `docs/plans/2026-10-20-email-design.md`, `odd/tasks/transactional-email.md` | `ac9eb02` (PR #9) | `GET /get-session` fell under Better Auth's 60/minute per-IP rule, link-hover preloads burned it, and the shell read the 429 as signed out. Any deployment hits this | **Candidate, first choice.** A bug fix with no local assumptions, and upstream still has neither half: `get-session` appears nowhere in its `auth.ts`, and its `session-guard.ts` still reads the session without checking the error |
| D2 | Local notes in `AGENTS.md` | `AGENTS.md` | `266cf3f` (dual Pi sessions and `mem_save`), `3921dcb` (Node 24 sqlite warning) | How this checkout is run; the Node 24 note explains a test failure that is not a defect | Never as-is. The Node 24 note could go upstream as a test fix, not as a note |
| D3 | This fork's branch protection, and the way its pull requests land | `docs/branching.md` | `8e73a3d` (the protection enabled on `main`), `5def609` (stacked pull requests land through `develop`) | Describes `main` protected with pull requests only, admins enforced, and releases merged through the GitHub UI; also the stacked-PR rule, written after a child merged into its parent's branch left its work stranded outside `develop` | Never. It documents this fork's repository settings and workflow |
| D4 | Gentle Graph artifacts ignored | `.gitignore` | `b49e123` | A local indexing tool's regenerable files | Never |
| D5 | The pre-commit hook is executable | `.githooks/pre-commit` (mode `100644` → `100755`; the content is the same blob, `7e56100`) | `1f11c14` | Without the bit, `git` never runs the hook and the 5,000-token size check silently does nothing | **Candidate.** Checked on 2026-12-10: upstream still carries `100644` on that same blob, so every contributor there is skipping the hook. The fix is one `chmod +x` |
| D6 | Bank sync with each user's own Enable Banking credentials; the first fetch of a mapped account is handed to the Worker's `waitUntil` and logs its start and its outcome, so a reload mid-fetch no longer loses it silently; a mapped account can also be synced on demand (`POST /api/bank-sync/links/:id/sync`) with the PSU headers its bank declares in `GET /aspsps`, so the fetches a user starts spend the attended quota while the daily sync sends none, and the provider's 422 and 429 have their own messages | `apps/api/src/features/bank-sync/`, `apps/web/src/features/bank-sync/`, migrations `0021`–`0025` with their snapshots and journal, `apps/api/src/shared/aes-gcm.ts` and its test, `apps/api/src/shared/log.ts` (the `info` level), `transaction.external_id`, `bank_connection.reminded_for`, the i18n keys, and, under `apps/api/src/`, the places the feature reaches into: `app-env.ts`, `db.ts`, `index.ts`, `shared/errors.ts`, `demo/move-guest-data.ts`, `push/` (the consent reminder and `deliverPush`), `scheduled/`, `transactions/`, `test/` (`app.ts`, `bank-sync-provider.ts`, `push-provider.ts`, `feature-boundaries.test.ts`, `http-wiring.test.ts`), and, under `apps/web/src/`, `features/accounts/`, `features/settings/`, `features/balances/overview-page.tsx`, `routeTree.gen.ts`, `routes/_app/accounts.tsx`, `routes/_app/inbox.tsx`, `server.ts`, `shared/invalidation.ts`, `shared/navigation.ts`, `shared/query-keys.ts`, `shared/ui/app-sidebar.tsx`, `features/boundaries.test.ts` and the bank-sync tests; plus `GLOSSARY.md`, `wrangler.jsonc`, `docs/architecture.md`, `docs/screens.md`, `docs/plans/2026-10-18-finance-domain-design.md`, `docs/plans/2026-12-08-enable-banking-byo-design.md`, `odd/tasks/enable-banking-byo.md` | `feat/enable-banking-byo` (PR #10), plus the D1-limit hotfix `71ef77c` (PR #13) | European open banking is what this instance needs (PSD2); upstream targets Colombia, where open finance is still being phased in by the regulator. 107 of the 159 files are this feature | **Keep local for now.** The parts worth proposing later are the credential storage (AES-GCM with the user id as AAD) and the authorization callback; the rest depends on European regulation upstream has no use for |
| D7 | The cozar design system: tokens from `@cozardev/tokens` (slate `signal`, IBM Plex), Babel pinned to 7 for the React Compiler, and the system traits: the section LED, the button cut and the period partials. Since 0.1.1 the package also owns the `--radius-*` scale and the `--cut-*` sizes, so `styles.css` keeps only the money colors, the Tailwind mapping, the utilities and the base layer; a token changes in the package, never here | `apps/web/src/styles.css`, `apps/web/package.json`, `pnpm-workspace.yaml`, `pnpm-lock.yaml`, `shared/ui/page.tsx`, `shared/ui/button.tsx`, `routes/_app.tsx`, `features/balances/period-totals.tsx`, `partial.ts`, `DESIGN.md`, `docs/components.md`, `AGENTS.md`, both i18n catalogs | `7819a9b`, `a2a553f` (branch `feat/cozar-tokens`); the traits on `feat/cozar-traits`; the 0.1.1 bump and the docs rule on `chore/tokens-0-1-1` | This fork adopts the cozar visual identity; the palette and type live in a shared package, not here | Never as a whole: it is this fork's brand. The partials rule (a delta under a period total) could go upstream on its own, in upstream's tokens |
| D8 | The product is called CZFinance and carries the cozar logo; the landing drops the open-source / self-host section | both i18n catalogs (`app_name`, the keys naming the product, and `landing_section_open` with its `landing_open_*` set), `apps/web/public/push-sw.js`, `apps/api/src/features/mcp/mcp.routes.ts` (`serverInfo.name`), `features/landing/landing-page.tsx` (the repository link is this fork) with `features/landing/open-source.tsx` deleted, the icons and the logo (`apps/web/public/*.svg`, `favicon.ico`, the `.png` icons and `screens/*.png`, `shared/ui/brand/*.svg`, `shared/ui/logo.tsx`), `docs/images/assistant-connected.png` deleted, the brand section of `DESIGN.md`, `README.md`, `LICENSE`, `TRADEMARKS.md`, `CHANGELOG.md`, `scripts/og.html`, the titles of `AGENTS.md`, `CODING_STANDARDS.md`, `DESIGN.md`, `docs/architecture.md`, `docs/mcp.md` and `docs/screens.md`, and `odd/tasks/czfinance-brand.md` | PRs #19, #20 and #21 (`673a360`, `8a2e999`, `db69cd7`, `7af0c1b`, `e09ea1c`, `178ca28`, `80cd317`, `2621334`, `b1bfb4c`, `38a8cf8`, `a271a9f`), then `eeed7c2` and `9c74b00` | This fork is its own product; upstream is credited in the README, and `LICENSE` keeps its MIT notice with this fork's copyright line added; `TRADEMARKS.md` keeps the CZFinance and cozar names and marks out of the MIT License. Packages `@dqfinance/*`, the Worker, D1 and R2 names and the `X-DQFinance-*` webhook headers keep the upstream name, so merges and deploys stay as they were | Never: it is this fork's brand |
| D9 | The divergence register, and the rule that a divergence gets a row | `docs/fork.md`, `.github/pull_request_template.md`, the "Diverging from upstream" section of `CODING_STANDARDS.md`, and the two bullets in `AGENTS.md` | `be9de94` (the table), `5d0d8ed` (the template and the rule) | Upstream tracks no fork, so it has neither a register nor a template that asks for one. Here the row is part of the change: the template asks on every pull request, and `AGENTS.md` and `CODING_STANDARDS.md` say it is added in the same one | Never as-is: it describes this fork's register. The practice is general, but upstream has nothing to compare it against |

## Already settled

Listed so nobody re-proposes or re-merges them. None of these is a divergence today — where their files differ, it is through the rows above — but they got there in three different ways, and the difference matters when planning the next one:

**Landed upstream from this fork** — the route works, it has been walked twice:

- The light theme with its two-palette token layer (`c080fb8` here, `6665939` upstream, merged as upstream PR #54 from `dcozargrafia/feat/light-theme`).
- The invite guards: capped uses under concurrent sign-ups and the role-change check (upstream PR #56 from `dcozargrafia/fix/superadmin-invite-guards`, `d1d52c1`).

**Upstream's own version, which we adopted** — not ours, and a reminder that building something here does not mean building it differently:

- Invite-gated sign-up and the removal of the guest demo. Upstream shipped its own admin console and registration modes (`b2dda01`, merged in `fcf96f0`), and the realignment `bb7b564` replaced this fork's auth-side version with it.

**Dropped here** — a divergence that stopped being one because we gave it up:

- The Spain Spanish copy of the catalog (`6ab8f39`). The realignment `bb7b564` overwrote it with upstream's neutral Spanish, so what the catalogs add now is D6's keys, D7's words and D8's name, not the copy. Re-applying it means a new decision and a new proposal, not a merge.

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
- Merge `upstream/develop` into `develop` at least once a month. The longer the gap, the worse the merge, and this list is only as good as the merge is recent.
