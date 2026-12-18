# Divergences — Web UI and screens (D18)

Index and rules: [fork.md](../fork.md). How to refresh, send back upstream and keep merges cheap: [fork-workflow.md](../fork-workflow.md).

## D18

| How | Detail |
| --- | --- |
| What | The design-canvas convention: the synced design system (`design/system.md` and `design/system.html`) is tracked, while every artboard folder under `design/` is gitignored (`design/*/`) and throwaway. The artboards are deleted once the chosen direction is implemented and verified, so only the reference that outlives a feature travels in git |
| Files | `.gitignore` (`design/*/`), `design/system.md`, `design/system.html` |
| Our commits | `feat/overview-redesign` (this commit, with D16's root `design/` docs tier in `b655fb9`) |
| Why | Dani, verbatim: «los designs no los queremos conservar una vez estén hechos, pero el system sí». `design/*/` ignores the slug folders without touching the two tracked files at the root of `design/`, which the docs tier that D16 added is what lets be committed at their size |
| Upstream | **Never as-is.** Checked against `upstream/develop` at `b342114`: upstream has no `design/` folder. The rule exists for this fork's own design canvas and its root `design/` docs tier |
