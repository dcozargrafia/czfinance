# Unreleased changelog fragments

Each pull request adds one file here instead of editing `CHANGELOG.md`, so parallel branches never touch the same lines. `pnpm version:bump` folds every fragment into the new release section of `CHANGELOG.md`, oldest issue first, and deletes them. This README stays.

- **Name:** `<issue>-<slug>.md`, the issue the pull request closes and its branch slug: `55-due-bill-push.md`. A file with any other name is ignored.
- **Content:** one or more sections, each followed by its entries. Any other heading stops the bump.
  - For whoever **uses the app**, the Keep a Changelog sections: `### Added`, `### Changed`, `### Deprecated`, `### Removed`, `### Fixed`, `### Security`.
  - For whoever only **works on it** (skills, tooling, CI, docs for contributors), `### Development`, whatever the kind of change.
- **How it counts:** before 1.0, an entry under `### Added` or `### Removed` makes the release a minor; everything else, `### Development` included, a patch. A fragment can hold both audiences: a feature under `### Added`, the skill that came with it under `### Development`.
- **Entry:** what changed for whoever uses or works on the app, in the shape of the entries already in `CHANGELOG.md`:

```markdown
### Added

- **Budget alerts at 80% and when over** (PR #87, #57) — **Daniel Cózar** (`@dcozargrafia`):
  - An expense that makes its category budget cross 80% or 100% of the month sends a push, once per threshold, budget and month.
```

Write the fragment with the issue number before opening the pull request, then add the PR number once it exists. A pull request with nothing worth telling (a typo, a test-only change) adds no fragment.
