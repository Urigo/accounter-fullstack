# @accounter/israeli-payroll

## 0.1.0

### Minor Changes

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
