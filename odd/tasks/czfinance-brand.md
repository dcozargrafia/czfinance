# CZFinance brand

Objective: in this fork the product carries the cozar identity and is called CZFinance, while the repo
docs keep saying it is a fork of DQFinance. Branch `feat/czfinance-brand`, worktree
`.worktrees/czfinance-brand`, from `origin/develop` `ea89ad4`.

## Specs

S1. "quiero que sustituyamos logos y demás imagen de marca de dqfinance por los nuestros propios."
S2. "En la documentación del repo tiene que seguir diciendo que viene de un fork de dqfinance, pero en nuestro fork el producto pasa a llevar nuestra imagen y es czfinance"
S3. Scope (Dani's choice): "Solo lo visible": logos, texts, push, landing and the MCP server name. Packages `@dqfinance/*`, the Worker, D1, R2 and the webhook headers stay `dqfinance`.
S4. Spelling (Dani's choice): "CZFinance".
S5. Logo (Dani's choice): "Monograma cz + FINANCE", the same structure as today's `dq` + `FINANCE` lockup, built from the cozar brand kit (`cz` repo, `brand/`).
S6. Landing (Dani's choice): "Quitar la sección de la landing" (the open-source / self-host section). The README keeps the fork mention.
S7. `LICENSE` keeps Diego's MIT copyright notice unchanged (MIT requires it).
S8. Trademark notice (Dani, via cz), verbatim: "The CZFinance and cozar names, logos and icons are not licensed under the MIT License. They are trademarks of Daniel Cózar and may not be used without permission. The MIT License covers the source code only." Plus a README line.
S9. Lockup (Dani, via cz): "FINANCE va en IBM Plex Mono Regular 400"; "FINANCE en mayúsculas, tracking 0.16em, capitales de 64 (la mitad del monograma) con la línea de base en el borde inferior del monograma, separación 64, en color muted." SVG classes `.ink` -> `--ink`, `.accent` -> the brand slate `#68758a` (not `--signal`), `.muted` -> `--muted-foreground`.

## Tasks

| ID | Spec | Route | Surface | Commit | State |
| --- | --- | --- | --- | --- | --- |
| T1 | S5 | cz session | lockup `cz` + `FINANCE`, mark, favicon and PNGs from the cz brand kit | cz `brand/out` | done |
| T2 | S3, S4 | inline | i18n `app_name` and the keys naming the product (en, es), `push-sw.js` title, MCP `serverInfo.name` | `673a360` | done |
| T3 | S6 | inline | `features/landing/open-source.tsx`, `landing-page.tsx`, its i18n keys | `8a2e999` | done |
| T4 | S1, S5, S9 | inline | `apps/web/public/` logo files, `shared/ui/logo.tsx`, `app-sidebar.tsx`, `DESIGN.md` Logo section | `e09ea1c`, `5784d64`, `2621334`, `d5f4678` | done |
| T5 | S1 | inline | `og.png` (`scripts/og.html`), `screens/*.png` of the landing showcase, `docs/images/assistant-connected.png` (README) | `178ca28`, `80cd317` | done |
| T6 | S2, S7 | inline | README, `DESIGN.md`, `docs/*.md` titles, `AGENTS.md`, `docs/fork.md` row | `db69cd7` | done (Logo section of DESIGN.md goes with T4) |
| T8 | S8 | inline | `TRADEMARKS.md`, README License, `docs/fork.md` D8 | `7af0c1b` | done |
| T7 | all | parent | `pnpm check-types`, `pnpm test`, `pnpm build`; render both themes | - | done |

## Log

L1 (user, verbatim): "vale, entonces esto ya está. Ahora, antes de hacr un release quiero que sustituyamos logos y demás imagen de marca de dqfinance por los nuestros propios. En la documentación del repo tiene que seguir diciendo que viene de un fork de dqfinance, pero en nuestro fork el producto pasa a llevar nuestra imagen y es czfinance"
L2: Brand map (explorer): 9 image files plus `logo.tsx`; 9 i18n keys per locale name the product (`landing_chat_status` is lowercase `dqfinance`); `push-sw.js:11` hard-codes the title; MCP `serverInfo.name` is `dqfinance`. Renaming `wrangler.jsonc` names would create a new empty Worker/D1/R2; `X-DQFinance-*` webhook headers break receivers. No PWA manifest exists.
L3: Decisions S3-S6 by Dani. The cz brand kit has the monogram and a `COZAR` lockup, not a product lockup; its script fixes the text to `COZAR`, so the `cz` + `FINANCE` lockup is requested from the cz session.
L4: T3 points the landing's repository links (footer, "connect an agent" guide) and the README deploy button at this fork (public), since the self-host section is gone and the code CZFinance runs is the fork's. `docs/screens.md` still said the scroll line was lilac; fixed to `signal` in T3.
L5: cz relayed Dani's decisions S8 (trademark notice) and S9 (lockup type and proportion); cz delivers `czfinance-logo.svg`, `logo-mark.svg`, `favicon.svg`, `favicon.ico`, `png/apple-touch-icon.png`, `png/icon-512.png` from `brand/out`.
L6: Dani's choices for T5: the agent retakes the landing screens from the demo; the og.png footer shows this fork's repository; the README's Grok capture is removed for now.
L7: T4 renders `Logo` and `LogoMark` inline from the generated SVGs (`?raw`), tying `--cozar-ink`/`--cozar-muted` to the app theme; an `<img>` follows the OS theme instead. The lockup moved from `h-7` (149px) to `h-8` (170px) for the kit's 160px minimum; on a phone the landing bar shows the monogram alone, because the 170px lockup wrapped "Iniciar sesión". The hero eyebrow still had the old `//` marker; replaced by the LED.
L8: Verification: check-types, test (api 635, web 123 + 40, scripts 8, 0 failures) and build green on the final tree. Rendered: lockup and mark colors in explicit light and dark (in-app browser, OS dark); system light in Chrome; desktop overview, movements and accounts in Chrome (from `vite preview`, the demo account); phone bars at 375px (app and landing). Native assess: medium, review not due.
L9: The cz kit prefixed its SVG classes (`.ink` -> `.cozar-ink`, `.accent` -> `.cozar-accent`, `.muted` -> `.cozar-muted`) so an inline `<style>` cannot collide with the app's own class names; the `--cozar-*` variables and the paths did not change, so the theme binding in `Logo`/`LogoMark` stays as it was. Recopied the six files from `brand/out` (`favicon.ico` and the PNGs came out identical).
L10: The kit's 160px rule was for the COZAR lockup by width; the product lockup is measured by height, 16px minimum, so `h-7` (149px wide) was valid. Kept `h-8`; what the rule does require is the monogram alone on a phone, where the 170px lockup wrapped "Iniciar sesión".
L11: The second kit round also had to reach `apps/web/public/logo.svg` and `logo-mark.svg`, the copies served to `og.html` and to anything fetching a logo by URL; they were still the first round's. All eight copies (six in `public/`, two imported as `?raw`) now share the blob sha the cozar API reports for `brand/out`: `c1cfc227` lockup, `5706d56b` mark, `943ba229` favicon.svg, `52a15983` favicon.ico, `43e4b580` apple-touch-icon, `7492ce4a` icon-512. Checked with `git hash-object --no-filters` and `cmp`, not by eye.
