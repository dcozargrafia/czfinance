### Development

- **The shared components are a workspace package, `@dqfinance/ui`** (PR #156, #132) — **Daniel Cózar** (`@dcozargrafia`):
  - Any app of the workspace can import them (`@dqfinance/ui/button`) with their Tailwind mapping and base styles (`@dqfinance/ui/styles.css`). The app looks and behaves the same.
  - An app gives the components their words through `UiStringsProvider`; the text stays in `packages/i18n`.
  - The shell, the brand, the theme switch and the router states stay in `apps/web/src/shared/ui`; `docs/components.md` lists each with its reason. `shadcn add` now runs from `packages/ui`.
