### Development

- **A catalogue of the shared components** (PR #158, #133) — **Daniel Cózar** (`@dcozargrafia`):
  - `pnpm catalogue` opens a Storybook with every component of `@dqfinance/ui`, its variants and its states, in both themes and both languages, without an account or the API. It is never deployed.
  - A new component needs its stories: `pnpm test` fails when one is missing or does not render, and CI builds the catalogue.
