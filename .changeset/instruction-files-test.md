---
---

A test that keeps the agent instruction files honest. Tests and agent instructions only; no
release.

- `scripts/__tests__/instruction-files.test.ts` (new) checks every `CLAUDE.md`, `REVIEW.md`, and
  the rules, agents, skills and commands under `.claude/` and `plugins/`: backticked repo paths and
  `@` imports exist, named `yarn` scripts are real, no bidi, zero-width or Unicode tag characters,
  and a `CLAUDE.md` stays within 200 lines.
- References it found stale or ambiguous now give the path from the package or repo root.
