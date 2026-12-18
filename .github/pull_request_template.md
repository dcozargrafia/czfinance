<!--
A short pull request body: what changed, why, and how it was verified.
Keep it honest: name what was not verified instead of leaving it out.
-->

## What and why

<!-- One or two paragraphs. Link the design or task document if there is one. -->

Closes #

## Verified

<!-- Commands that ran and their result, and what you checked by hand. -->

- [ ] `pnpm check-types && pnpm test && pnpm build`
- [ ] A layout change was rendered and read, not only typed

## Upstream

<!-- This fork tracks diegoquinfa/dqfinance. Run `git diff --stat upstream/develop develop`: anything that differs is a divergence. -->

- [ ] Anything this pull request adds or changes that upstream does not have has its row in [docs/fork.md](../docs/fork.md) and its entry under `docs/divergences/`
- [ ] Nothing here: the diff against `upstream/develop` is unchanged by this pull request
