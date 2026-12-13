---
---

Fix the pre-commit hook: it now runs through `yarn` instead of `npm`, and lint-staged runs Prettier
on every staged file it can format (the old `*.--write` glob matched nothing). Developer tooling
only; no release.
