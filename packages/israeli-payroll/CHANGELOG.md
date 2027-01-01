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

- [#6024](https://github.com/Urigo/accounter-fullstack/pull/6024) [`a185cfc`](https://github.com/Urigo/accounter-fullstack/commit/a185cfcf691b2a1403503ab735aa0addc1de1478) Thanks [@Urigo](https://github.com/Urigo)! - More credit points from Form 101. `Form101Facts` takes `combatReserveDaysPreviousYear`, the days of
  reserve duty as a combat soldier in the previous tax year, and gives the points of section 39ב: the
  2026-2027 table, and the permanent one from 2028 (`combatReservistPoints`).
  
  Two rules now follow section 40(ב) more closely. The extra point of a single or sole parent needs a
  child who lives with them. The point for sharing the cost of children (`childMaintenanceShare`)
  needs a child who lives with the other parent, and is not added to the extra point.
  
  In the app, an employee's tax profile records a sole parent, the share in the cost of children who
  live with the other parent, and combat reserve days, for the payslip and Form 101. Alimony gives its
  point only to an employee who is married now, as section 40א says, and the payslip says so when it
  does not. An Israeli employee's ID number must pass its check digit.

- [#6189](https://github.com/Urigo/accounter-fullstack/pull/6189) [`1b1e86e`](https://github.com/Urigo/accounter-fullstack/commit/1b1e86e91d274b9fc3987f0998fe5c4d73370754) Thanks [@Urigo](https://github.com/Urigo)! - Form 126 can be sent to the Tax Authority and Bituach Leumi as downloaded. The file follows one that
  payroll software wrote and both authorities accepted: visual Hebrew in code page 862
  (`encodeReportFile`), yes/no answers as 1 and 2, the children by their section of Form 101, and
  fields that were left empty before: the marginal tax rate, the number of pension funds, all the
  imputed income, extra pay, the address in its parts, what the credit points are given for, and both
  income tax and Bituach Leumi file numbers. The credit points are weighted over the year instead of
  added up, and the monthly wages count the imputed income, so they agree with the employees' totals.
  
  The audit screen chooses the report: the final one of the year, or the earlier ones to Bituach Leumi
  for the whole year or for January to June, and whether it corrects a report that was already sent.
  `payrollForm126File` takes `report` and `correction`.
  
  The income tax part of Form 102 states the wages with the imputed income too, and its Bituach Leumi
  part the 11-digit file number.

### Patch Changes

- [#6207](https://github.com/Urigo/accounter-fullstack/pull/6207) [`984b7dc`](https://github.com/Urigo/accounter-fullstack/commit/984b7dc37d996bba0e3685364a5945f35f879a1a) Thanks [@Urigo](https://github.com/Urigo)! - The Form 106 field codes are checked against the Tax Authority's edition of 12.2026. They are the
  same as before.

- [#6185](https://github.com/Urigo/accounter-fullstack/pull/6185) [`e473142`](https://github.com/Urigo/accounter-fullstack/commit/e473142201e063aab4dabc14e830f08ca30b341f) Thanks [@Urigo](https://github.com/Urigo)! - Form 126 covers the whole year: months that were not paid through a payroll run are taken from their
  salary records, in the file and in the summary PDF, and a worker who has only salary records is
  included. The fields that salary records do not hold are named, with the workers and months to
  check, under the download buttons.
  
  Form 126 also follows the Tax Authority's layout more closely: the taxed part of a severance deposit
  is in its own field (40א), only the use of a car is in the car field (27), pay above the Bituach
  Leumi ceiling is reported apart from the pay below it (126 and 127), the job type is taken from the
  tax profile, and the monthly records count the employer's share of Bituach Leumi. `buildForm126`
  includes that share in `months[].nationalInsuranceAndHealth`.

- [#5829](https://github.com/Urigo/accounter-fullstack/pull/5829) [`eef008a`](https://github.com/Urigo/accounter-fullstack/commit/eef008a6e5e8a2d143848f98258cab5fba4a3e13) Thanks [@Urigo](https://github.com/Urigo)! - Declare class fields instead of constructor parameter properties, so the package compiles with
  `erasableSyntaxOnly`. No change to the public API.

- [#5813](https://github.com/Urigo/accounter-fullstack/pull/5813) [`54d0bc8`](https://github.com/Urigo/accounter-fullstack/commit/54d0bc8fb9d2a88fb5a504c4fd78208eacce5235) Thanks [@Urigo](https://github.com/Urigo)! - Build with TypeScript 7.1 (`tsc` 7.1.2). The emitted JavaScript is unchanged apart from where a few
  comments land; declaration files differ only in union member order and quote style.
