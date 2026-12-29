### Development

- **`check-types` leaves the route tree alone** (PR #222, #184) — **Daniel Cózar** (`@dcozargrafia`):
  - `pnpm check-types` no longer drops the last lines of `routeTree.gen.ts`: it runs TanStack Start's own generator (`pnpm --filter @dqfinance/web generate-routes`), the one `dev` and `build` use, so none of them dirties `git status`. Two files for one route still fail it.
  - `@tanstack/router-cli` and `tsr.config.json` are gone: nothing uses them any more.
