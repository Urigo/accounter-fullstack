# @accounter/israeli-payroll

## 0.1.0

### Minor Changes

- [#5986](https://github.com/Urigo/accounter-fullstack/pull/5986) [`9f8a50e`](https://github.com/Urigo/accounter-fullstack/commit/9f8a50ea38bb95be3b823902d3d71eda9b870dd6) Thanks [@Urigo](https://github.com/Urigo)! - The package is now ESM only and needs Node.js 22.12 or later (`green-invoice-graphql`: 22.15, as
  before). The API is unchanged. CommonJS code can still `require()` it on those versions; the separate
  CommonJS build is gone. Files under `dist` moved: `dist/esm`, `dist/cjs` and `dist/typings` are now
  just `dist`, so import from the package name. The npm package holds only the build, no longer the
  tests and sources.

- [#5570](https://github.com/Urigo/accounter-fullstack/pull/5570) [`863fe76`](https://github.com/Urigo/accounter-fullstack/commit/863fe76f2184490b9c2e84b2985763741f0af37b) Thanks [@Urigo](https://github.com/Urigo)! - New package: Israeli payroll for any employer. `calculatePayslip` and `runPayrollMonth` compute
  gross to net and employer cost with the cumulative income-tax method, credit points from Form 101
  (with catch-up), surtax, the 45א pension credit, taxable excesses of employer deposits, Bituach
  Leumi and health (categories, bands, regulation 5 spreading) and tax coordination, for 2021-2026
  with every law parameter tied to its official source. Also: Form 102, 106 and 126 data, an audit of
  recorded payslips, labor-law calculators (minimum wage, convalescence, sick pay, annual leave,
  severance) and a weekly law watch that reports when the sources change.

- [#5722](https://github.com/Urigo/accounter-fullstack/pull/5722) [`7fbdab2`](https://github.com/Urigo/accounter-fullstack/commit/7fbdab248b99992956497c4fc9ece4755000f1d7) Thanks [@Urigo](https://github.com/Urigo)! - Form 102 reports additional payments (convalescence pay, bonuses, wage differences) on their own,
  under report code 03, as payroll software files them: the regular report (code 01) has the month's
  pay without them. `buildForm102` returns them as `additionalPayments`, `renderForm102Reports`
  prints a month's reports in one PDF, and a code 03 report has no income-tax section.
  
  The Bituach Leumi reduced band now applies in full in a partial month (a joiner or a leaver), as
  payroll software reports it. `prorateReducedBandInPartialMonth: true` keeps prorating it by
  calendar days.

### Patch Changes

- [#5829](https://github.com/Urigo/accounter-fullstack/pull/5829) [`eef008a`](https://github.com/Urigo/accounter-fullstack/commit/eef008a6e5e8a2d143848f98258cab5fba4a3e13) Thanks [@Urigo](https://github.com/Urigo)! - Declare class fields instead of constructor parameter properties, so the package compiles with
  `erasableSyntaxOnly`. No change to the public API.

- [#5813](https://github.com/Urigo/accounter-fullstack/pull/5813) [`54d0bc8`](https://github.com/Urigo/accounter-fullstack/commit/54d0bc8fb9d2a88fb5a504c4fd78208eacce5235) Thanks [@Urigo](https://github.com/Urigo)! - Build with TypeScript 7.1 (`tsc` 7.1.2). The emitted JavaScript is unchanged apart from where a few
  comments land; declaration files differ only in union member order and quote style.
