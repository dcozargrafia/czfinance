# Light mode

Add a light theme to the DQFinance web app, keeping the editorial identity: near-monochrome, one lilac signal, square corners. The dark theme stays the default when the operating system gives no preference.

Branch: `feat/light-mode`. Touches `apps/web` and the design docs only. No database change, no API change.

## Specs

- **S1.** The user asked: "incorporar modo claro en nuestro fork". A light theme exists next to the dark one, and every token the app paints with has a light value.
- **S2.** "Seguir al sistema operativo" for the initial choice: with no saved preference, `prefers-color-scheme` decides. An explicit choice made by the user wins over the system, in both directions.
- **S3.** "Ambos": the theme is switchable from the shell and from Settings, and both read and write the same one preference.
- **S4.** "Lo que sea más simple": the preference lives on the device (a cookie), with no schema migration and no `userId` query, and the page never paints the wrong theme first.
- **S5.** The user asked to review the design docs: `DESIGN.md` names both themes and their values in the same change, because `DESIGN.md:5` says "When the two disagree, fix whichever one is wrong in the same change". `docs/components.md` keeps its closed token list and gains the dual-value note.
- **S6.** `DESIGN.md:57-60` rules survive in light mode: every text pair passes WCAG AA, `faint` is decorative only, and the only raw colors stay the card faces, the category marks and the contact chart.

## Tasks

| ID | What | Spec | Route | Commit |
| --- | --- | --- | --- | --- |
| T1 | Palette: `light-dark()` values for every token, `color-scheme` driven by `data-theme` | S1, S2, S6 | inline | 1 |
| T2 | Preference module (cookie, parse, resolve) + unit test | S2, S4 | inline | 1 |
| T3 | Anti-flash: inline head script sets `data-theme` before paint | S4 | inline | 1 |
| T4 | Two surfaces: shell icon and Settings option, one preference | S3 | inline | 2 |
| T5 | Theme-aware leftovers: card-face text, logo wordmark/mark, category marks, `theme-color`, toaster | S1, S6 | inline | 2 |
| T6 | Docs: `DESIGN.md` color + accessibility, `docs/components.md` | S5 | inline | 2 |
| T7 | Verify: contrast table, `check-types`, `test`, `build`, render both themes | S1-S6 | inline | - |

## Evidence

- Commits: `c0f25a0` (palette, preference module, anti-flash), `dc6d9ef` (two surfaces, leftovers, docs).
- Slice boundary: the two commits read as one review (430 authored lines between them; `git log --oneline b49e123..HEAD`). Split them only if the reviewer asks: the palette is the unit that needs scrutiny, the surfaces follow from it.
- Checks: `pnpm check-types`, `pnpm test` (77 tests, 12 new), `pnpm build`; WCAG contrast table; browser rendering of the landing page in both palettes, plus `getComputedStyle` on canvas, ink, muted and the wordmark.
- Not verified here: the signed-in shell and Settings screens, which need the API and have no mock harness in this checkout (see the Validation note in `dashboard-distribution.md`).

## Log

- **L1.** User, verbatim: "quiero una nueva feature / incorporar modo claro en nuestro fork (pero hay que revisar los docs de DESIgn"
- **L2.** Decisions on L1, in this session: default "Seguir al sistema operativo"; surfaces "Ambos" (shell icon and Settings page, sharing one preference); persistence "Lo que sea más simple".
- **L3.** Evidence, explorer handoff: `styles.css` is a single flat `:root` (38 color vars, 37 `--color-*` utilities), Tailwind v4; `html { color-scheme: dark }` at `styles.css:285`; no theme provider, cookie or `prefers-color-scheme` anywhere; the document shell is server-rendered (`routes/__root.tsx:58-83`) but `_app` is `ssr: false`, so the preference cannot come from the user's settings table before paint.
- **L4.** Evidence, contrast computed with the WCAG formula: the dark values reproduce `DESIGN.md`'s own figures (soft 11.54:1, muted 7.27:1), so the formula matches the doc. Every proposed light pair passes AA: ink 16.42:1, soft 10.08:1, muted 5.50:1, signal 5.58:1, income 4.74:1, destructive 5.16:1, primary button 16.42:1.
- **L5.** Scope kept out, with reasons: no `localStorage` duplicate of the cookie; no per-account theme column; the fixed card-face palette and the contact pastels stay as they are (they read at 9.8:1 or better on the light canvas); `docs/plans/2026-10-19-web-redesign.md:7` ("Dark only... `prefers-color-scheme` handling goes away") is a dated plan record and is left untouched.
- **L6.** Evidence, browser: rendering caught a defect types and tests cannot. Flipping `data-theme` live left every element carrying `transition-colors` on the OLD palette (the surface repainted, the text did not), which is exactly what the new shell button does. Verified the cause by setting `transition: none` inline on the element: the color snapped to the correct one. Fixed with an `html[data-theme-switching]` flag that `applyThemePreference` raises around the swap and drops on the next frame. Re-verified by screenshot: the whole header flips at once, in both palettes.
- **L7.** Evidence, pipeline: `light-dark()` in a custom property is lowered by Lightning CSS to `--lightningcss-light/dark` with a `prefers-color-scheme` block for the system and attribute blocks for the choice. It behaved correctly in the production CSS, but the palette now uses plain duplicated blocks (light in `:root`, dark twice), which reads without knowing the minifier and keeps `color-scheme` in one place.
- **L8.** Verified: `node --test` 12/12 on the preference module; `pnpm check-types`; `pnpm build`; browser checks with `getComputedStyle` (system default dark, explicit light `#faf9f6`/`#1b1b16`, explicit dark `#0a0a0a`/`#f0f0ec`) and screenshots of the landing page in both palettes. Not verified: the signed-in screens (shell button, Settings picker), because they need the API and this checkout has no mock harness; their code paths are the same `applyThemePreference` verified above.
- **L9.** Native review: `assess` returned `medium` from Pi and `high` from native (auth signal on `sign-in-form.tsx`), `reviewDue: true`; `inspect` was ready, `start` asked for consent, and the human chose "Skip this time" for this candidate. No lineage was created and the switch stays on, so delivery is an ordinary decision.
- **L10.** The file-size hook refused the second commit (`settings-page.tsx` was 56 bytes over 5,000 tokens). It was not bypassed: `NewCategoryForm` moved to `features/categories/new-category-form.tsx`, which is also where the architecture doc puts a category use case.
