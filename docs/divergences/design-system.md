# Divergences — Design system, brand and this register (D7–D9)

Index and rules: [fork.md](../fork.md). How to refresh, send back upstream and keep merges cheap: [fork-workflow.md](../fork-workflow.md).

## D7

| How | Detail |
| --- | --- |
| What | The cozar design system: tokens from `@cozardev/tokens` (slate `signal`, IBM Plex), Babel pinned to 7 for the React Compiler, and the system traits: the section LED, the button cut and the period partials. Since 0.1.1 the package also owns the `--radius-*` scale and the `--cut-*` sizes, so `styles.css` keeps only the money colors, the Tailwind mapping, the utilities and the base layer; a token changes in the package, never here |
| Files | `apps/web/src/styles.css`, `apps/web/package.json`, `pnpm-workspace.yaml`, `pnpm-lock.yaml`, `shared/ui/page.tsx`, `shared/ui/button.tsx`, `routes/_app.tsx`, `features/balances/period-totals.tsx`, `partial.ts`, `DESIGN.md`, `docs/components.md`, `AGENTS.md`, both i18n catalogs |
| Our commits | `7819a9b`, `a2a553f` (branch `feat/cozar-tokens`); the traits on `feat/cozar-traits`; the 0.1.1 bump and the docs rule on `chore/tokens-0-1-1` |
| Why | This fork adopts the cozar visual identity; the palette and type live in a shared package, not here |
| Upstream | Never as a whole: it is this fork's brand. The partials rule (a delta under a period total) could go upstream on its own, in upstream's tokens |

## D8

| How | Detail |
| --- | --- |
| What | The product is called CZFinance and carries the cozar logo; the landing drops the open-source / self-host section |
| Files | both i18n catalogs (`app_name`, the keys naming the product, and `landing_section_open` with its `landing_open_*` set), `apps/web/public/push-sw.js`, `apps/api/src/features/mcp/mcp.routes.ts` (`serverInfo.name`), `features/landing/landing-page.tsx` (the repository link is this fork) with `features/landing/open-source.tsx` deleted, the icons and the logo (`apps/web/public/*.svg`, `favicon.ico`, the `.png` icons and `screens/*.png`, `shared/ui/brand/*.svg`, `shared/ui/logo.tsx`), `docs/images/assistant-connected.png` deleted, the brand section of `DESIGN.md`, `README.md`, `LICENSE`, `TRADEMARKS.md`, `CHANGELOG.md`, `scripts/og.html`, the titles of `AGENTS.md`, `CODING_STANDARDS.md`, `DESIGN.md`, `docs/architecture.md`, `docs/mcp.md` and `docs/screens.md`, and `odd/tasks/czfinance-brand.md` |
| Our commits | PRs #19, #20 and #21 (`673a360`, `8a2e999`, `db69cd7`, `7af0c1b`, `e09ea1c`, `178ca28`, `80cd317`, `2621334`, `b1bfb4c`, `38a8cf8`, `a271a9f`), then `eeed7c2` and `9c74b00` |
| Why | This fork is its own product; upstream is credited in the README, and `LICENSE` keeps its MIT notice with this fork's copyright line added; `TRADEMARKS.md` keeps the CZFinance and cozar names and marks out of the MIT License. Packages `@dqfinance/*`, the Worker, D1 and R2 names and the `X-DQFinance-*` webhook headers keep the upstream name, so merges and deploys stay as they were |
| Upstream | Never: it is this fork's brand |

## D9

| How | Detail |
| --- | --- |
| What | The divergence register, and the rule that a divergence gets a row |
| Files | `docs/fork.md`, `.github/pull_request_template.md`, the "Diverging from upstream" section of `CODING_STANDARDS.md`, and the two bullets in `AGENTS.md` |
| Our commits | `be9de94` (the table), `5d0d8ed` (the template and the rule) |
| Why | Upstream tracks no fork, so it has neither a register nor a template that asks for one. Here the row is part of the change: the template asks on every pull request, and `AGENTS.md` and `CODING_STANDARDS.md` say it is added in the same one |
| Upstream | Never as-is: it describes this fork's register. The practice is general, but upstream has nothing to compare it against |
