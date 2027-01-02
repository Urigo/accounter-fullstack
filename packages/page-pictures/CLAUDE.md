# page-pictures Package

Gets a file, answers with a picture of one page. The interface, the limits and what the sandbox
stops are in `README.md`; keep it in step with the code.

- Files come from strangers. Only `src/drawing/` ever opens one, in a process of its own that
  `src/process.ts` starts with its rights. Code outside it may look at the first bytes of a file
  (`src/kind.ts`) and at nothing else, and trusts nothing that a drawing process says.
- No secrets, no calls to anything, no Accounter imports, and nothing of a file in the log. The one
  exception is `src/reach.ts`, which tries to get out to make sure that it cannot.
- A new library for drawing needs its folder in `READABLE` in `src/process.ts`. Never add a right.
- pdf.js leaves out what it cannot do in Node without an error. Every option in `src/drawing/pdf.ts`
  and every part of `src/drawing/browser.ts` is there for a file that came out wrong without it, and
  a test draws such a file. After an update of a library, also look at a few pictures yourself,
  above all at Hebrew.
- The tests start the built code, so `test` builds first. They are not in the root Vitest config.
- The repo is public. Every file in the tests is made up, or an official blank form.

## Verify

```bash
yarn workspace @accounter/page-pictures typecheck
yarn workspace @accounter/page-pictures lint
yarn workspace @accounter/page-pictures test
```
