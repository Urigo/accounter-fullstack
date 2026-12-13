---
---

Code review standards. Docs and agent instructions only; no release.

- `REVIEW.md` (new, root) says how a PR is reviewed here: what counts as Important, what to always
  check, what evidence a finding needs, and what not to report. The `review-pr` skill and the
  `code-reviewer` agent read it from `main`.
- Conventions that only the review skill held now live where the coding agent reads them: tenant
  scope and money in `packages/server/CLAUDE.md`, migrations in a new
  `packages/migrations/CLAUDE.md`, changesets in the root `CLAUDE.md`.
- Rules that contradicted the code are fixed: the provider `@Injectable` scope, and "down"
  migrations, which the forward-only migrator never had.
- `docs/code-review/README.md` explains how the rules are added, tested and retired.
