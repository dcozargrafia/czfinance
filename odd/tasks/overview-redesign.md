# Overview redesign

The summary page `/overview` ("Resumen") rebuilt around the three questions Dani actually opens the
app for: what the month is costing him per category against its budget, what his balances are right
now, and whether anything is waiting for review.

Issue: [#72](https://github.com/dcozargrafia/czfinance/issues/72). It blocks #61 and #62.

Chosen direction: `design/overview-redesign/01-un-vistazo.html`. The other two artboards are
alternatives, not chosen. Design system: `design/system.md` and `design/system.html`.

## Specs

- **S1** — What he opens the app for, verbatim: «es que ahora mismo hay mucha info que no me sirve de
  mucho / quiero ver en qué se me va el dinero por categoría (y comparando con el presupuesto) /
  los saldos que tengo ahora mismo / si tengo movimientos por revisar». The overview answers those
  three and stops competing with them.
- **S2** — «hay mucha info que no me sirve de mucho» (answer «me parece bien tu propuesta»): the
  month forecast, the safe-to-spend card and the net worth section leave the overview. They are not
  deleted: S6 names where each one goes.
- **S3** — The new block, answer «C» to "how much detail": the top 5 categories by spending in the
  selected month, each with its bar; where the category has a budget, the bar carries the limit as a
  mark. Capped at 5 rows on mobile, with a link to `/budgets`. Per currency, never converted or
  summed across currencies.
- **S4** — Categories with no budget **do** appear in the list, with their amount and no limit mark.
  Accepted by Dani's silence on the sub-decision that shipped inside the recommended answer to P4;
  recorded here as accepted implicitly, not stated by him.
- **S5** — The period control is reduced to the month: Week and Year leave the overview (answer «me
  parece bien tu propuesta» to P2).
- **S6** — Where the exiles go (answer «me parece bien» to P3), no new page and no new route:
  the month forecast → `/calendar`; safe-to-spend → `/budgets`; net worth with its per-currency
  assets, card debt, net and the 3M / 12M chart → `/accounts`.
- **S7** — The band keeps the total balance in the primary currency; `/accounts` receives the full
  per-currency breakdown and the history chart (answer «me sirve como dices» to P6).
- **S8** — Recent movements are reduced from 8 to 5 rows and stay last (answer «A» to P5).
- **S9** — «Por confirmar» stays, shrunk, in position 2, and renders only when it has items.
- **S10** — Reading order on the mobile at 390px, from P6: band → «Por confirmar» → Gastos →
  Cuentas → Últimos movimientos.
- **S11** — Short titles, verbatim: «cambia los títulos por títulos más cortos rollo Gastos, Cuentas,
  Últimos movimientos».
- **S12** — A block with no data renders nothing, verbatim: «si por ejmplo no hay tarjetas de
  crédito pues que no aparezca nada». No empty state, no placeholder, no section heading; the
  section numbering takes the next free number so the visible sequence never skips
  (`DESIGN.md`, "Layout").
- **S13** — Mobile first at 390px, then desktop. The band's two columns stay a container query at
  64rem, not a viewport breakpoint (`DESIGN.md`, "Layout").
- **S14** — Revoked precedent: «Budgets never appear on the overview» (`odd/tasks/budgets.md:29`)
  and the safe-to-spend card's exclusion of per-category budgets
  (`odd/tasks/safe-to-spend.md:37-41`). Dani revoked both explicitly for this feature. The budget
  **page** `/budgets` keeps its full detail; the overview carries the top 5 only.
- **S15** — The five category bars share **one** scale (spent ÷ the largest spend in the list) and
  the budget is a mark on that same scale, so the lengths stay comparable and overspending reads as
  "the bar passes the mark". A per-row percent-of-limit scale would make the bars incomparable and
  is rejected.
- **S16** — Visual constraints, inherited and not renegotiated: no new colors, no cards, no boxed
  lists (`odd/tasks/dashboard-distribution.md` S7); hairline rows; square corners; two weights;
  expense in `ink` with `−` and never red; the period partial in `label-mono`
  `muted-foreground` with no color (`DESIGN.md`, principles 2 and 10).
- **S17** — Implementation constraints, from Dani's brief: work in
  `.worktrees/overview-redesign` on branch `feat/overview-redesign` from `develop`, never in the
  main checkout; `pnpm install --frozen-lockfile --prefer-offline` then
  `pnpm --filter @dqfinance/i18n build`; update `docs/screens.md` (the `/overview` row) in the same
  PR; verify a layout change rendered, captured at 390px and on desktop, and read the capture (the
  mock harness under `## Validation` of `odd/tasks/dashboard-distribution.md` when the local
  Workers runtime cannot start); `pnpm check-types && NODE_OPTIONS=--no-warnings pnpm test &&
  pnpm build` must pass; no staged file over 20.000 bytes; push, PR and merge are Dani's decisions.
- **S19** — Merge order: the two-tier size-hook PR (`chore/file-size-two-tier`) must merge **before**
  this feature's PR. `design/system.md` is 20.647 bytes and `design/system.html` is 26.439, so the
  old 20.000-byte limit refuses both and the new 48.000-byte docs tier admits them. **Satisfied:** it
  merged as PR #50, `b655fb9`, a merge commit with `d328763` as its second parent.
- **S20** — Divergence register, from the coordinator, who owns it: `docs/fork.md` is now an index
  and each divergence has its full entry under `docs/divergences/<area>.md`. This redesign opens a
  **new** area file `docs/divergences/ui.md`, titled "Web UI and screens". It does not go in
  `reports.md` (that area is report semantics: D13 category spending, D14 inbox categories, D15
  excluded movements) and not in `design-system.md` (D7 is the `@cozardev/tokens` package). Two rows:
  one for the overview redesign, naming which blocks leave `/overview` and where they go, and one for
  the design-canvas convention that keeps `design/system.md` and `design/system.html` tracked while
  `design/*/` artboards are ignored. Both rows also go in the `docs/fork.md` index, with
  `docs/screens.md`.
- **S21** — The row numbers are **not settled**. The coordinator assigned D16 to the redesign and D17
  to the design convention, but the size-hook change is itself a content divergence (verified:
  `upstream/develop` has `scripts/check-file-size.mjs`, `.githooks/pre-commit` and
  `CODING_STANDARDS.md`, and no row covers the size check today) and its PR merges first, so it needs
  a number too. Proposal sent: the hook takes D16 in `docs/divergences/small.md` and this feature
  becomes D17 and D18. Waiting on her answer; do not write a number into `docs/divergences/ui.md`
  before it arrives. **Resolved:** she confirmed the split — D16 the hook in `small.md`, D17 this
  redesign and D18 the design convention, both in the new `docs/divergences/ui.md`, because the
  register numbers in merge order and the hook merges first.
- **S22** — The band's `01` index carries the section LED, the square `signal` mark about 7×7, like
  every other section. Dani asked for it: «en la sección 01 falta el cuadradito». **He was right, and
  it was missing from the artboard, not from the app.** Verified: `develop` already renders
  `<Eyebrow index="01">` at `apps/web/src/features/balances/overview-page.tsx:118`, and `Eyebrow`
  draws `size-[7px] bg-signal` whenever it gets an index (`apps/web/src/shared/ui/page.tsx:9-21`). So
  S22 needs **no code change**; the defect was documentation. `DESIGN.md` under "Layout" called the
  lede "a bare mono eyebrow", the artboard inherited that error, and the sentence is rewritten in the
  T2 commit to say the lede carries the LED and its `01` like every section heading while still not
  being a `Section` and keeping no rail and no action.
- **S18** — Coordination: another session implements "exclude income/expense movements" on
  `feat/exclude-transactions`, which touches the period totals and the overview partials. If this
  redesign touches those same pieces, warn the coordinator **before** starting so the merge order is
  settled.

- **S23** — The pull request's base is `develop`, never `chore/file-size-two-tier`: the coordinator
  deleted that remote branch after merging #50. Verified before relying on it — `d328763` is an
  ancestor of `origin/develop` and is exactly the merge-base of `feat/overview-redesign` with it, so
  retargeting is a base change alone, with no rebase and no conflicts. This is what
  `docs/branching.md:28-33` requires of a stacked child: "once the parent is merged, retarget the
  child to `develop` before merging it".

## Tasks

| ID | Specs | Route | Commit |
| --- | --- | --- | --- |
| T1 | S3, S4, S15 | Decidido inline, sin código: combinar en el cliente los dos endpoints existentes. `GET /api/spending/by-category?month=` da el gasto de todas las categorías del mes y `GET /api/budgets` da el límite de cada una. Sin endpoint nuevo y sin tool MCP nuevo. Ver L13 | n/a |
| T2 | S1, S2, S5, S8, S9, S10, S11, S12, S13, S16 | The overview page itself: drop the forecast, safe-to-spend and net worth sections, reduce the period to the month, add the Gastos block, shorten the titles, make every block conditional, cut movements to 5 | `92b71fb`, `cabfd11` |
| T3 | S6, S7 | The month forecast lands on `/calendar` | `556f241` |
| T4 | S6 | Safe-to-spend lands on `/budgets` | `3edb196` |
| T5 | S6, S7 | Net worth with its per-currency breakdown and the 3M / 12M history chart lands on `/accounts` | `cb59ed7` |
| T6 | S17, S19, S20, S21, S22 | Docs: `docs/screens.md` rows for `/overview`, `/calendar`, `/budgets` and `/accounts`; the new `docs/divergences/ui.md` area file with D17 and D18 and their lines in the `docs/fork.md` index; the `DESIGN.md` "Layout" exception sentence that S22 reverses; the rendered capture at 390px and on desktop; and the full check run | `ec1337f`, `a6b8670`, `84f757e`, `65c48ef`, `c0cf410` |

Risk, per task:

- **T1 — Risk: item 3.** It touches `GET /api/spending/by-category`, an endpoint `/spending` already
  consumes, and `feat/exclude-transactions` touches the same period aggregation. S18 applies before
  this task starts.
- **T2 — Risk: item 3.** It removes three sections other docs describe and changes the page's
  section numbering, which `docs/screens.md` and `odd/tasks/dashboard-distribution.md` pin.
- **T3, T4, T5 — Risk: item 3.** Each moves a block into a page that already has its own spec and
  its own `docs/screens.md` row.
- **T6 — Risk: none.**

- **L15** — PR #50 merged as `b655fb9` and the coordinator deleted the remote
  `chore/file-size-two-tier`. Verified with `git fetch` and `git merge-base --is-ancestor`, not
  assumed: `d328763` is an ancestor of `origin/develop`, the merge-base of `feat/overview-redesign`
  with it is `d328763` exactly, and `origin/develop..feat/overview-redesign` was empty at that point
  because the T3-T5 worker had not committed yet. Stacked-PR practice confirmed against
  `docs/branching.md:28-33` and D3 in `docs/divergences/small.md`, whose rule exists because a child
  once merged into its parent's branch and stranded its work outside `develop` (PR #17).
- **L16** — `.gitignore` carries `design/*/`, which ignores the artboard slug folders but **not**
  `design/system.md` or `design/system.html`, so those two stay tracked and travel in this PR.
  Verified with `git status --porcelain -uall design/`.

- **L19** — T2 landed in `92b71fb` (month control and the Gastos block) and `cabfd11` (short titles,
  hidden empty blocks, five movements). `period-totals.tsx` was left untouched: instead of modifying
  the shared component, a new `overview-period.tsx` replaces it on the overview alone, and a preserve
  test renders `SourcePage` and asserts its 6M / 12M control and stacked totals still work. That is
  the right answer to the shared-code trap, so no differential check was needed. Shared scale:
  `width = amount / largest` and `mark = min(100, limit / largest)`, one scale per currency block.
- **L20** — S22 turned out to be a documentation defect, not a missing feature; see S22 for the
  evidence. The artboard was corrected earlier in this session and the real code needed no change.
- **L21** — Open staleness outside T2's surfaces: `odd/tasks/dashboard-distribution.md` still pins 8
  movements and the old band, and `docs/features.md:39,43` still calls the forecast and the
  safe-to-spend card overview blocks. Both belong to T6.

## Log

- **L17** — T3 hit a real architectural barrier, not a coding error: `apps/web/src/features/boundaries.test.ts`
  refuses `calendar → spending` because `calendar` is index 14 and `spending` is 17 in `ORDER`, so the
  import reaches forward. Dani chose to document the edge rather than move the forecast. Evidence
  behind the choice: `ALLOWED_EDGES` already carries `['balances', 'spending']` for exactly this
  reason ("the overview opens spending, spending never reads back"); `spending-api.ts` is one module
  mirroring the three endpoints of the `spending` API feature (`safe-to-spend`, `forecast`,
  `by-category`), so moving only the forecast's client would split it from its endpoint; and the move
  would be inconsistent with T4, where `safe-to-spend` also leaves the overview but needs no
  exception because `budgets` (19) sorts after `spending` (17). Reordering `ORDER` so `calendar` sorts
  after `spending` was considered and rejected: it would flip the currently legal
  `card-statements → calendar` and `savings-goals → calendar` edges.
- **L18** — T2 will hit the same wall from the other side: the Gastos block imports `useBudgets` from
  `features/budgets`, and `balances` (11) → `budgets` (19) is forward too. It gets its own
  `['balances', 'budgets']` entry **in the T2 commit**, next to the import that justifies it. Adding
  it early would leave a dangling exception whose comment describes code that does not exist yet.

- **L1** — Dani, verbatim: «quiero rediseñar la página inicial (Resumen) para que se vea lo que
  realmente me resulte útil. Y la cosa es que todavía no tengo muy claro qué es lo que me resulta
  útil». Three-step definition: discover what he opens the app for, filter the current overview
  through it, then see directions before deciding. No branch and no code until the three steps end.
- **L2** — Step 1, what he wants, verbatim: «es que ahora mismo hay mucha info que no me sirve de
  mucho / quiero ver en qué se me va el dinero por categoría (y comparando con el presupuesto) /
  los saldos que tengo ahora mismo / si tengo movimientos por revisar».
- **L3** — Fact found before asking: budgets already exist (`/budgets`, one standing limit per
  category per month, `apps/api/src/features/budgets/budget.schema.ts`) and category spending
  already exists (`/spending`, `odd/tasks/category-spending.md`), but the overview shows neither.
  His main want is exactly what the overview lacks.
- **L4** — Precedent surfaced, not re-proposed silently: «Budgets never appear on the overview»
  (`odd/tasks/budgets.md:29`) and the safe-to-spend card's explicit exclusion of per-category
  budgets (`odd/tasks/safe-to-spend.md:37-41`). Dani revoked both. Recorded as S14.
- **L5** — Dani never answered the open usage question (how often, from which device, what he does
  right after). Rather than leave it silently assumed, it was folded into the P6 order proposal as a
  stated assumption: mostly mobile, a few times a week, a glance of seconds, usually ending on
  another screen. He approved the order («me sirve como dices»), so the assumption stands as
  accepted. If it is wrong, S10 and S13 are the specs to reopen.
- **L6** — Direction chosen: «un vistazo (opción 1) pero cambia los títulos por títulos más cortos
  rollo Gastos, Cuentas, Últimos movimientos, y si por ejmplo no hay tarjetas de crédito pues que no
  aparezca nada». Applied to `design/overview-redesign/01-un-vistazo.html` only; the other two
  artboards were left untouched as alternatives. Recorded as S11 and S12.
- **L7** — Design system synced, since `design/` did not exist: `design/system.md` and
  `design/system.html`, read-only from `@cozardev/tokens@0.1.1/tokens.css` and its `DESIGN.md`,
  `apps/web/src/styles.css` and the repository `DESIGN.md`. Two self-inflicted deviations were
  caught and fixed before reporting: invented category-mark and card-face colors, replaced with the
  real `CATEGORY_MARK_COLORS` and `CARD_FACE_COLORS` values.
- **L8** — Disposal of `design/`, Dani verbatim: «los designs no los queremos conservar una vez
  estén hehcos, pero el system si». So `design/*/` (every artboard slug folder) is gitignored and
  `design/system.md` and `design/system.html` stay tracked; the artboards are deleted once the
  chosen direction is implemented and verified.
- **L10** — The coordinator session answered the collision: `feat/exclude-transactions` merged as PR
  #46 (`71491cc`) and PR #49 is merged too (`589d87e`), so `develop` already carries both and no
  rebase is pending. Verified with `git merge-base --is-ancestor`; `develop` HEAD is `92eee04`.
- **L11** — The coordinator's four instructions on the register are recorded as S19, S20 and S21. The
  numbering question in S21 is open and was sent back to her.
- **L12** — The two-tier size hook (Dani's decision, separate PR, merges first per S19) is on
  `chore/file-size-two-tier` in `.worktrees/file-size-two-tier`. An independent verifier found and
  reproduced a blocker in the first candidate: `limitFor` used `path.includes('/design/')`, so any
  folder named `design` at any depth got the docs tier, and a 21.000-byte `.ts` under
  `apps/web/src/design/` passed with exit 0 while the same file at the root was refused. Fixed
  test-first (RED `48000 !== 20000`, GREEN 16/16), amended to `0a4c967`. The verifier's casing nit was
  inverted and was corrected with evidence before acting on it: `limitFor` lowercases the path before
  matching, so root `Design/probe.ts` gets the **docs** tier, not the code tier. Accepted as intended
  on case-insensitive filesystems and pinned by a test.
- **L13** — T1 settled without writing API code. Verified in the worktree: `list-budgets.ts:20-21`
  already returns each budget's `spent` for the current month, and
  `apps/web/src/features/spending/spending-api.ts:36-42` already exposes
  `GET /api/spending/by-category`. So the Gastos block combines the two in the client; no new
  endpoint, no new MCP tool. **Binding rule for T2:** both sources carry a "spent" figure, so the
  block takes its amounts from `/api/spending/by-category`, making its numbers match `/spending`,
  and takes **only the limit** from `/api/budgets`. Two competing amounts on one row would be a
  defect, and S15's single scale depends on one amount per row.
- **L14** — The hook branch closed clean: commit `d328763`, native review approved with zero
  findings (lineage `review-f9867bcbdefdf526`), independent verifier 8/8 across four rounds,
  including a mutation test proving the new `checkStagedFiles` coverage is not vacuous — reverting
  the filter to `bytes > BYTE_LIMIT` fails exactly one test, the right one. `.worktrees/overview-redesign`
  was created stacked on `d328763`, not on `develop`, so the new docs tier is already in force there
  and `design/system.md` at 20.647 bytes can be committed.
  `design/system.md` is 20.647 bytes and `design/system.html` is 26.439. The limit lives in
  `scripts/check-file-size.mjs` as `TOKEN_LIMIT = 5_000` with `BYTES_PER_TOKEN = 4`, is wired by
  `.githooks/pre-commit`, is documented at `CODING_STANDARDS.md:65`, and is pinned by
  `scripts/check-file-size.test.mjs:7`. Dani wants it changed or removed («no tiene sentido, nos
  bloquea mucho»). The repo already shows the cost three times: `docs/fork.md` was split into
  `docs/fork-workflow.md` (`odd/tasks/category-spending.md:38`), a commit was refused over
  `docs/architecture.md` at 20.315 bytes (`odd/tasks/convert-to-transfer.md:97`), and
  `docs/fork.md` is recorded as sitting at the ceiling (`odd/tasks/exclude-transactions.md:43`).
  Decision pending; the hook's own `IGNORED` list already exempts paths by rule, so a scoped
  exemption needs no new mechanism.
- **L22** — T6 rendered evidence, through the gitignored mock harness (`apps/web/mock/`, never
  imported by the app): the real system Chrome driven by Playwright (playwright-core 1.64.1) with
  **CDP `Emulation.setDeviceMetricsOverride`** and `window.innerWidth` read back to prove the
  width, not a claim. `/overview` at 390, 1024, 1280 and 1440, normal and with
  `?empty=spending,cards,movements`; `/calendar`, `/budgets` and `/accounts` at 390 and 1280.
  **Horizontal overflow 0 px at all 14 captures** (`scrollWidth - innerWidth`). **axe-core 4.10.2
  (wcag2a, wcag21aa) 0 violations at all 14**, incomplete 0 (passing rules: overview 18, calendar 25,
  budgets 16, accounts 26). The captures were read: at 390 the page is one column in the order
  band, Gastos, Cuentas, Últimos movimientos; the empty month numbers 01 Saldo total and 02 Cuentas
  with no gap and no empty block; `/calendar` shows the forecast as 02, `/budgets` the
  safe-to-spend card as 01, `/accounts` net worth with its 3M / 12M chart as 01. **No category name
  clips at 390**: scrollWidth equals clientWidth on every row (Supermercado 106/106, Vivienda 61/61,
  Transporte 78/78, Ocio 32/32, Salud 41/41). In the real browser the end-of-scale mark (Vivienda,
  limit 900 over the largest spend 620,5) sits at `right: 0px` and its right edge measures 0.00 px
  past the track's right edge; Supermercado's mark keeps `left: 80.6%`. One truncation seen and not a
  defect: the credit-card name truncates to "Tarjet..." in the 5-column half at 1024.
- **L23** — Defect found in that evidence and **not fixed, because it is outside T6's allowed edit
  surfaces**: with no credit cards (`?empty=cards`, the S12 case), `apps/web/src/features/balances/overview-page.tsx`
  keeps `lg:grid-cols-12` on the Accounts grid while the single remaining accounts half carries no
  `lg:col-span`, so from 1024 px up that list squeezes into 1 of 12 columns and its names truncate
  to "A..." and "Vacac..." (capture `overview-empty-1440.png`; at 390 it is full width). Candidate
  one-class fix: `lg:col-span-12` on the accounts half when `!split`, in
  `apps/web/src/features/balances/overview-page.tsx`. Reported to the parent as
  `interaction_required`; nothing in the file was touched.
- **L24** — T6 landed as three commits on `feat/overview-redesign`: `ec1337f` (the budget mark
  clamp: RED on the at-end mark expecting `right: 0px` and getting `''`, GREEN 7/7 in
  `overview-page.test.tsx`; a first `clamp()` attempt was dropped because happy-dom discards it, so
  it was neither observable in a test nor verifiable), `a6b8670` (D18, `design/system.md`,
  `design/system.html` and the `design/*/` rule in `.gitignore`), `84f757e` (D17 and its
  `docs/fork.md` row, the corrected `/overview` row in `docs/screens.md`, `docs/features.md`
  lines for `balances/` and `spending/`, and the superseded note atop
  `odd/tasks/dashboard-distribution.md`), then the close commit carrying this table and Log.
  `/calendar`, `/budgets` and `/accounts` rows of `docs/screens.md` were confirmed against the
  code and needed no edit. Checks from the worktree root: `pnpm check-types` exit 0;
  `NODE_OPTIONS=--no-warnings pnpm test` exit 0 (786 api node:test, 136 api vitest, 96 web vitest
  in 21 files, 20 scripts tests; 1,038 passing, 0 failing); `pnpm build` exit 0.
  `apps/web/src/routeTree.gen.ts` is re-dirtied by `tsr generate` during `check-types` and was
  restored from `HEAD` before every `git add`, confirmed with `git status --porcelain`.
- **L25** — L23 resolved by the parent in `c0cf410`, at the cause rather than with the one-class patch
  L23 proposed: the 12-column grid now exists only when both halves render. The mirror case, only
  credit cards and no accounts, had the same defect and L23 missed it. RED: the two lone-half tests
  failed with `expected 'grid gap-10 lg:grid-cols-12 …' not to contain 'lg:grid-cols-12'`; GREEN
  9/9. happy-dom computes no layout, so the tests pin the cause, and the pixels were measured by an
  independent verifier: no cards gives the accounts list 684 px at 1024 and 888 px at 1440, full
  width with names intact, and both halves still split 7 / 5. The no-accounts state stays
  **unverified rendered** because the mock harness has no flag for it; it rests on its unit test and
  on both halves sharing the same `split` conditional. Final checks: `pnpm check-types && pnpm test
  && pnpm build` exit 0, 1,040 passing and 0 failing; axe 0 violations and overflow 0 px, reproduced
  by the verifier on `/overview` and `/accounts` at 390. Issue #72 was opened for this feature under
  the repository's new rule that every piece of work comes from an issue; the pull request carries
  `Closes #72`. Checked against the closed `wontfix` issues, which that rule makes decisions
  against: only #68, converting currencies into one net worth, touches this screen, and the redesign
  respects it by never converting.
- **L26** — Native-review adjudication: all six findings fixed, plus one follow-up the captures exposed.
  **R3-001 (WARNING):** a block now hides only when its query succeeded with nothing. On `/overview`
  the audit found and fixed three failures besides Latest movements: "To confirm" (both recurring
  expenses and recurring transfers kept the section with inline alerts), the inbox line, and Latest
  movements itself; Gastos already handled its queries (`spending.error` kept the block and
  `budgets.error` was already rendered inside the block), while the accounts half, cards half and
  in-transit line come from `balances`, whose failure already replaces the page with its alert.
  **R3-002 (WARNING):** `/accounts` now replaces the Net worth figures and chart with an inline
  `role="alert"` when `balances.error` is set; the old overview returned the full-page alert
  (`git show develop:apps/web/src/features/balances/overview-page.tsx`), so the block no longer reads
  as zero wealth. The capture then showed the account rows still printing `0 €` on that failure; they
  now omit their amounts instead (`e2a0358`). **R2-002:** the budget marker anchors to the right edge
  on the same rounded percentage it renders (`99.96%` rounds to `100%`), pinned at that boundary.
  **R2-003:** the fixture comment now says three categories (two budgeted, one without); a six-category
  test proves only the five largest render and the shared scale divides by the largest of those five.
  It passed on the first run because the implementation was already right, so no RED existed for it.
  **R2-004:** the `'USD'` last-resort currency is byte-for-byte the old overview's expression (only
  `accounts[0]` became `balanceRows[0]`); kept and now commented. **R2-001:** the stale "bare mono
  eyebrow" sentence in `design/system.md` is rewritten to match `DESIGN.md` ("carries the section LED
  and its `01` like every section heading, but is still not a `Section` and keeps no rail and no
  action"); `design/system.html` has no copy of that claim (grep confirmed). TDD: RED was six failing
  focused Vitest cases (four overview error states, the R2-002 mark, the accounts balances error) and
  the follow-up zero-amount test failed with `€0`; GREEN after the fixes, 19 focused tests in the two
  files, and the whole suite passed. Commits: `da99e5a` (overview errors, mark, cap and fixture),
  `7208827` (accounts net worth alert and USD comment), `7198ca9` (design-system and screens docs),
  `e2a0358` (omit account amounts on balances failure), `a044e52` (screens note), then the Log commit
  carrying this entry. Final checks from the worktree root:
  `pnpm check-types && NODE_OPTIONS=--no-warnings pnpm test && pnpm build` exit 0; API node:test 786,
  API Vitest 136, web Vitest 106 in 21 files, scripts 20: 1,048 passing, 0 failing; 0 staged
  `routeTree.gen.ts` occurrences. Error-state captures at 390px via the gitignored mock harness
  (`?fail=transactions` and `?fail=balances`; flag added only to `apps/web/mock/fixtures.ts` and the
  mock `unwrap` reading the body message): real system Chrome with CDP
  `Emulation.setDeviceMetricsOverride`, `innerWidth` read back as 390, overflow 0 px on both, and
  axe-core 4.10.2 (`wcag2a`, `wcag21aa`) 0 violations / 0 incomplete (21 passes overview, 19 accounts).
  The captures were read: the overview keeps `04 Últimos movimientos` with the red alert under its
  heading; `/accounts` shows the alert under `01 Patrimonio neto` and the account rows without zero
  amounts.
- **L27** — Review coverage of the whole branch, recorded because the branch cannot be reviewed as
  one candidate. `assess` on `589d87e..87f4811` returns high risk and `reviewDue` true, but START
  fails in preflight with `lens_context_budget_exceeded` (2,936 changed lines, 44 paths): no
  authority is created and no reviewer runs. The provider's instruction is to split into a chained
  sequence of smaller candidates. That chain exists and was verified contiguous with
  `git merge-base --is-ancestor`, each link an ancestor of the next and HEAD being the last:
  `589d87e..92eee04` is develop's own v0.6.0 merge-back and holds no work of this feature;
  `92eee04..d328763` is the two-tier size hook, approved with zero findings
  (`review-f9867bcbdefdf526`, shipped as PR #50); `d328763..1ae963e` approved
  (`review-edd80ae42ba49828`) with six advisories, all fixed; `1ae963e..e63053e` approved with zero
  findings (`review-02acdbe6b4152eb6`); `e63053e..87f4811` assessed medium with no review due.
  A request-context file counts against the same budget: passing this document to START failed that
  way before the candidate itself grew too large. `develop` was integrated by merge (`7f4e23a`),
  not rebase, so those receipts still name the commits they reviewed; its only conflict was the
  position of D19 and D20 in `docs/fork.md`, resolved without editing any row.
