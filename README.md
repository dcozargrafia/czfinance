# CZFinance

Personal finance tracker with an OAuth-protected MCP server, so AI agents can read and record your transactions.

CZFinance is a fork of [DQFinance](https://github.com/diegoquinfa/dqfinance) by Diego Quintana, carrying the [cozar](https://www.npmjs.com/package/@cozardev/tokens) identity. How it relates to upstream now: [docs/upstream.md](./docs/upstream.md); the upstream MIT license is kept in [LICENSE](./LICENSE).

One Cloudflare Worker serves both apps from one origin:

- `apps/api` — Hono REST API, Better Auth (OAuth 2.1 authorization server), MCP server at `/mcp`, D1 + Drizzle. Mounted on `/api/*`, `/.well-known/*` and `/mcp`.
- `apps/web` — the Worker itself (`src/server.ts`), a TanStack Start app: the landing page, sign-in and consent, onboarding, overview, accounts with a source detail page, movements (with CSV import), transfers, recurring, contacts, settings, and per-account documents.

Agent rules: [AGENTS.md](./AGENTS.md). Architecture: [docs/architecture.md](./docs/architecture.md). Conventions: [CODING_STANDARDS.md](./CODING_STANDARDS.md). UI rules: [DESIGN.md](./DESIGN.md). Branches, CI and deploys: [docs/git-and-deploy.md](./docs/git-and-deploy.md).

## Run locally

```bash
pnpm install
cp .dev.vars.example .dev.vars   # then set BETTER_AUTH_SECRET (openssl rand -base64 32)
pnpm db:migrate:local            # creates the local D1 database
pnpm dev                         # http://localhost:3000
```

`pnpm install` points git at `.githooks/` (the size and React Doctor checks); if you cloned without installing, run `git config core.hooksPath .githooks`. Do not skip the migrations: the dev server starts without them, but every API route answers `500` against an empty D1.

Open http://localhost:3000, create an account, and follow the setup wizard: country, language, and the currencies you use. It creates your categories and a cash wallet ("Wallet"), then you add your banks, accounts, products and cards under **Accounts**.

Without an account you can try the app: the landing page's **Try the demo** signs you in as a guest and fills it with six months of sample data. A guest cannot connect an AI agent over MCP, and keeps what it recorded when it signs up for real.

## Connect an agent

Point any MCP client that supports remote servers with OAuth at `http://localhost:3000/mcp` (or `<your origin>/mcp` once deployed). The client registers itself, sends you to sign in and approve access, and then gets these tools:

| Tool | What it does |
| --- | --- |
| `get_settings` | Country, language, timezone and enabled currencies (read-only) |
| `list_accounts`, `get_balance_history` | Every source with its id, balance or card debt; month-end assets and debt |
| `create_bank`, `create_bank_account`, `create_cash_wallet` | Banks, their accounts, and cash wallets, so an agent can set up a source end to end |
| `create_product`, `update_product`, `create_card`, `update_card` | Bank products and cards, including annual rate, brand and color |
| `list_categories`, `create_category` | Categories, including the system ones on request |
| `list_contacts`, `get_contact`, `create_contact`, `update_contact`, `delete_contact` | People and businesses, and where the money with one went |
| `create_transaction`, `list_transactions`, `summarize_transactions`, `update_transaction`, `delete_transaction` | Income and expenses, and totals for a period |
| `import_transactions` | A whole statement at once, with a dry-run preview and duplicate detection |
| `create_transfer`, `list_transfers`, `mark_transfer_received` | Moving your own money; card payments and in-transit transfers |
| `adjust_balance`, `list_balance_adjustments` | Set the real balance of a source, and the corrections made so far |
| `list_recurring`, `create_recurring`, `delete_recurring`, `confirm_recurring`, `skip_recurring` | Subscriptions and bills, and the "to confirm" inbox |
| `get_calendar` | Day by day: what moved and what falls due |
| `list_documents`, `delete_document` | The files attached to a source |

Inspect it with `npx @modelcontextprotocol/inspector`. Uploading and downloading files, onboarding, and changing settings stay in the web app.

## Common tasks

| Task | Command |
| --- | --- |
| Type-check, test, build everything | `pnpm check-types && pnpm test && pnpm build` |
| New migration after editing a `*.schema.ts` | `pnpm --filter @dqfinance/api db:generate` |
| Regenerate the Better Auth schema after changing plugins | `pnpm --filter @dqfinance/api auth:schema` |
| Regenerate Worker binding types after editing `wrangler.jsonc` | `pnpm --filter @dqfinance/api cf-typegen` |

## Deploying this instance

This instance deploys from `main`: GitHub Actions runs `pnpm run build && pnpm run deploy` (migrations, then the Worker) once the checks pass. Setup, branch rules and rollback: [docs/git-and-deploy.md](./docs/git-and-deploy.md). There is no one-click deploy and running this somewhere else is not supported: that is what [upstream](https://github.com/diegoquinfa/dqfinance) is for, and its README carries those instructions.

**Email (optional):** only the password-reset email exists. Each deployment picks its provider with its own secrets (`wrangler secret put`, or `.dev.vars` locally). With none, the "forgot password" link is hidden and everything else works.

| Provider | Secrets, plus `EMAIL_FROM` (for example `CZFinance <no-reply@example.com>`) |
| --- | --- |
| Cloudflare Email Service | the `EMAIL` binding (already in `wrangler.jsonc`): only `EMAIL_FROM`; or REST with `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` |
| Resend | `RESEND_API_KEY` |
| Any SMTP server | `SMTP_HOST`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_PORT` (default 465) |

`EMAIL_PROVIDER=cloudflare|resend|smtp` forces one; without it the first complete configuration wins, in this order: Resend, SMTP, Cloudflare REST, then the `EMAIL` binding. An incomplete one turns email off rather than failing.

- **Cloudflare:** the domain must use Cloudflare DNS, sending to any recipient needs Workers Paid, and the domain must be onboarded under *Email Service → Email Sending* (it adds the SPF and DKIM records). The API token (REST only) needs only *Email Sending: Edit*. Email Sending is in beta.
- **Resend:** verify the `EMAIL_FROM` domain in Resend.
- **SMTP:** port 465 (implicit TLS) or 587 (STARTTLS); Workers cannot open port 25. Authentication is `AUTH PLAIN`, one recipient per message.

**Bank sync (optional, fork only):** each user connects their own bank accounts through their own Enable Banking application, uploading its ID and `.pem` private key in Settings. Set `BANK_CREDENTIALS_KEY` (`openssl rand -base64 32`) so the keys are stored sealed; without it the settings section says bank sync is off, and deploys work as before. Local dev only reads the `.dev.vars` keys listed under `secrets.required` in `wrangler.jsonc`, so to try bank sync locally add `BANK_CREDENTIALS_KEY` to that list without committing it: committed, it would make every deploy without the secret fail. Changing the secret makes every stored key unreadable, so each user has to upload theirs again.

**Web push (optional):** Settings → Notifications reaches the browser only when the Worker has a VAPID key pair, so it can sign each push. Set three Worker secrets: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` (generate the pair with `npx web-push generate-vapid-keys`) and `VAPID_SUBJECT` (a `mailto:` address for the operator). Without them the section says notifications are not configured on this server and everything else works. Rotating the keys invalidates the existing subscriptions: each user has to enable notifications again, and no data is lost. Switching the setting on iPhone needs the app added to the Home Screen (iOS 16.4 and later only delivers web push to installed web apps).

**Custom domain:** add it in the dashboard (Worker → Settings → Domains & Routes). Keep `routes` out of `wrangler.jsonc`: a deploy replaces dashboard routes with the ones in the file. The auth issuer and the MCP URL follow whichever hostname a request arrives on, so there is nothing else to configure.

## License

[MIT](./LICENSE), for the source code only. The CZFinance and cozar names, logos and icons are not licensed under it: see [TRADEMARKS.md](./TRADEMARKS.md).
