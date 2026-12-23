# israeli-payroll-forms Package

PDF renderings of Israeli payroll forms and payslips, and the Form 126, pension-interface and
Bituach Leumi report files. Formats, sources and the points not verified against them are in
`README.md`; keep it in step with the code.

- The repo is public. Every name, ID number, file number, fund code and account in tests, examples
  and docs must be made up (check-digit valid IDs such as 000000018).
- `src/fonts/embedded.ts` is generated from `assets/*.ttf` by `yarn embed-fonts`; never edit it by
  hand. A test fails if it drifts from `assets/`.
- PDFs are pure layout: `src/pdf/document.ts` (`FormPdf`) draws, `src/bidi.ts` reorders Hebrew.
  Check a layout change by looking at the pages, not only the tests: `yarn examples`, then e.g.
  `qlmanage -t -s 1400 -o <dir> examples-out/payslip.pdf`.
- Form 126 position tables live in `src/files/form126-layout.ts` and are copied from the Tax
  Authority's spec for the year named there. A new tax year's spec means checking every table again.
- No runtime file reads and no `import.meta` in `src/`: the package also has to work bundled.

## Verify

```bash
yarn workspace @accounter/israeli-payroll-forms typecheck
yarn workspace @accounter/israeli-payroll-forms build
yarn workspace @accounter/israeli-payroll-forms test --run
```
