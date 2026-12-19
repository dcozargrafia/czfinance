# Documentation

Start with the [README](../README.md) to run the app. Agents start at [AGENTS.md](../AGENTS.md), which says which of these to read before each kind of change.

## The product

- [domain.md](./domain.md): the finance domain, the design decisions D1–D16 and the data model.
- [glossary.md](./glossary.md): what each domain noun means, and the name to use for it.

## The code

- [architecture.md](./architecture.md): the stack, the workspaces, the feature slices and their dependency order, the cron.
- [features.md](./features.md): what each feature folder owns, and the traps to respect there.
- [coding-standards.md](./coding-standards.md): naming, validation, tests, errors, i18n, adding a feature, the pre-commit hook.
- [mcp.md](./mcp.md): the MCP server, its OAuth flow and every tool.

## The interface

- [design.md](./design.md): how the app uses the `@cozardev/tokens` design system, the layout and the shell.
- [components.md](./components.md): the component catalogue.
- [screens.md](./screens.md): what each route holds, and the rules every screen follows.

## Shipping

- [git-and-deploy.md](./git-and-deploy.md): branches, CI, releases, hotfixes, deploys and rollback.
- [upstream.md](./upstream.md): how this fork relates to DQFinance.
- [CHANGELOG.md](../CHANGELOG.md): what each release changed; unreleased entries wait as fragments in [changelog/unreleased/](../changelog/unreleased/README.md).
