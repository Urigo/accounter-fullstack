# @accounter/israeli-payroll-forms

## 0.1.0

### Minor Changes

- [#5986](https://github.com/Urigo/accounter-fullstack/pull/5986) [`9f8a50e`](https://github.com/Urigo/accounter-fullstack/commit/9f8a50ea38bb95be3b823902d3d71eda9b870dd6) Thanks [@Urigo](https://github.com/Urigo)! - The package is now ESM only and needs Node.js 22.12 or later (`green-invoice-graphql`: 22.15, as
  before). The API is unchanged. CommonJS code can still `require()` it on those versions; the separate
  CommonJS build is gone. Files under `dist` moved: `dist/esm`, `dist/cjs` and `dist/typings` are now
  just `dist`, so import from the package name. The npm package holds only the build, no longer the
  tests and sources.

- [#5570](https://github.com/Urigo/accounter-fullstack/pull/5570) [`863fe76`](https://github.com/Urigo/accounter-fullstack/commit/863fe76f2184490b9c2e84b2985763741f0af37b) Thanks [@Urigo](https://github.com/Urigo)! - New package: renders Israeli payroll forms as PDFs (Form 101 pre-filled, Form 106, Form 102, the
  Form 126 summary and payslips with every field section 24 of the Wage Protection Law requires), and
  writes the Form 126 annual fixed-width file, the pension uniform employer interface XML (version 006)
  and a Bituach Leumi monthly per-employee sheet.

- [#5722](https://github.com/Urigo/accounter-fullstack/pull/5722) [`7fbdab2`](https://github.com/Urigo/accounter-fullstack/commit/7fbdab248b99992956497c4fc9ece4755000f1d7) Thanks [@Urigo](https://github.com/Urigo)! - Form 102 reports additional payments (convalescence pay, bonuses, wage differences) on their own,
  under report code 03, as payroll software files them: the regular report (code 01) has the month's
  pay without them. `buildForm102` returns them as `additionalPayments`, `renderForm102Reports`
  prints a month's reports in one PDF, and a code 03 report has no income-tax section.
  
  The Bituach Leumi reduced band now applies in full in a partial month (a joiner or a leaver), as
  payroll software reports it. `prorateReducedBandInPartialMonth: true` keeps prorating it by
  calendar days.

### Patch Changes

- [#6025](https://github.com/Urigo/accounter-fullstack/pull/6025) [`e191d7b`](https://github.com/Urigo/accounter-fullstack/commit/e191d7b18834af9b2a61a259d9d6d36990a749a2) Thanks [@Urigo](https://github.com/Urigo)! - Form 106 covers the whole year: months that were not paid through a payroll run are taken from their
  salary records, with the tax, contributions and deposits as recorded.
  
  Form 101 claims children in the section the form gives the parent: section 7 for a married woman and
  for a single parent who receives the child allowance, section 8 for every other parent. Section 5
  (a spouse without income) is no longer ticked from the tax profile, since it also needs the spouse
  to be of retirement age, disabled or blind.
  
  When the employer's deduction file number is not set, downloading a form says what is missing and
  who sets it.

- [#5829](https://github.com/Urigo/accounter-fullstack/pull/5829) [`eef008a`](https://github.com/Urigo/accounter-fullstack/commit/eef008a6e5e8a2d143848f98258cab5fba4a3e13) Thanks [@Urigo](https://github.com/Urigo)! - Declare class fields instead of constructor parameter properties, so the package compiles with
  `erasableSyntaxOnly`. No change to the public API.

- [#5813](https://github.com/Urigo/accounter-fullstack/pull/5813) [`54d0bc8`](https://github.com/Urigo/accounter-fullstack/commit/54d0bc8fb9d2a88fb5a504c4fd78208eacce5235) Thanks [@Urigo](https://github.com/Urigo)! - Build with TypeScript 7.1 (`tsc` 7.1.2). The emitted JavaScript is unchanged apart from where a few
  comments land; declaration files differ only in union member order and quote style.
