# israeli-payroll Package

Israeli payroll rules and calculation. What each rule does, its source and the open questions are in
`README.md`; keep it in step with the code.

- Every law parameter lives in `src/rules/years/yNNNN.ts` and cites a key of `SOURCES`
  (`src/rules/sources.ts`). A value that follows observed payroll software rather than a published
  text cites `observed_payroll_software`. Changing a value means bumping `RULES_VERSION` and adding
  a changeset.
- The repo is public. Every person, amount and company in tests and docs must be made up (round
  illustrative numbers). Never copy a real payslip into a test.
- Tests are offline. The law watch reaches the network only through its injected `fetcher`.

## Verify

```bash
yarn workspace @accounter/israeli-payroll typecheck
yarn workspace @accounter/israeli-payroll build
yarn workspace @accounter/israeli-payroll test --run
yarn workspace @accounter/israeli-payroll law-watch # live: fetches the official sources
```
