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

- [#6227](https://github.com/Urigo/accounter-fullstack/pull/6227) [`e119ab4`](https://github.com/Urigo/accounter-fullstack/commit/e119ab44668456e3fec03170ecae5ab8239aaaf2) Thanks [@Urigo](https://github.com/Urigo)! - The credit points after a discharge from the army depend on the length of the service. A tax profile
  without the months of service gives none, and until now nothing said so:
  
  - The payslip warns about it, in the months in which the discharge could still give points or make up
    for earlier months of the tax year. No amount changes.
  - The tax profile form says that the months are needed, once a discharge date is entered.
  - The Form 101 draft leaves the start of service for the employee to write. It used to print the
    discharge date there. In `Form101Data`, `dischargedSoldier.serviceStart` is optional.

- [#6202](https://github.com/Urigo/accounter-fullstack/pull/6202) [`04c2dd5`](https://github.com/Urigo/accounter-fullstack/commit/04c2dd5a8f634c61659ed680c4da5a364d35339f) Thanks [@Urigo](https://github.com/Urigo)! - Form 101 lists the employee's children, and says that it is a draft:
  
  - Section ג has the children who have not turned 19 in the tax year, with their birth date, custody
    and child allowance from the tax profile. It used to say that there were none. Accounter does not
    store their names or ID numbers, so the employee writes those: `name` and `id` of a child are now
    optional in `Form101Data`.
  - Without a tax profile for the year the form says that nothing is known about children, instead of
    that there are none.
  - The requests for tax credits count the same children, so an older child no longer ticks one.
  - The form, the "Tax forms" card and the "Forms" menu call it a pre-filled draft. The employee copies
    it to the Tax Authority's official form, which the card links to, and signs that one.

- [#6226](https://github.com/Urigo/accounter-fullstack/pull/6226) [`a2433d5`](https://github.com/Urigo/accounter-fullstack/commit/a2433d5a29d2ca9e191adba6f60822dade4ee543) Thanks [@Urigo](https://github.com/Urigo)! - The Form 101 draft asks only for credit that still runs in the form's year:
  
  - A degree, a discharge from the army or immigration that gives no credit points in the year is left
    out also when the tax profile is of that year. A new year's profile starts from the facts of the
    year before, so it can hold one that has ended.
  - The request of a single parent needs a child under 19 at home.
  - A child who turns 18 no longer ticks request 8, which has no box for that age.
  
  A sole parent's children at home are in both request 7 and request 8, as the official form asks.
  
  There is no request for a returning resident any more, because the current official form has none. In
  `Form101Data`, `exemptions.newImmigrant` has no `kind`.

- [#6225](https://github.com/Urigo/accounter-fullstack/pull/6225) [`85607aa`](https://github.com/Urigo/accounter-fullstack/commit/85607aa48a0ec03d3c6d3ba34961235e0c3cf8c7) Thanks [@Urigo](https://github.com/Urigo)! - A worker's profile has their health fund (קופת חולים), and Form 101 prints it. Until it is filled in,
  the form leaves the line empty for the employee, where it used to say that they are not a member of
  any health fund.
  
  - `Worker.healthFund` is one of the four funds, or `NONE` for somebody who is not a member. It is null
    when it is not known. `updateWorker` takes it.
  - In `Form101Data`, `employee.healthFund` is optional.

- [#6206](https://github.com/Urigo/accounter-fullstack/pull/6206) [`8f24304`](https://github.com/Urigo/accounter-fullstack/commit/8f243049097211a6022d690ecec9fc2e31e7c1e2) Thanks [@Urigo](https://github.com/Urigo)! - The pre-filled Form 101 is ready for a new tax year:
  
  - A year without a tax profile takes the facts of the latest earlier year: marital status, children,
    other income and requests for credit. The form says which year they are of, and asks the employee to
    check them. Reserve days, tax coordination certificates and requests for a credit that has run out
    are not carried over. Payroll itself still needs a tax profile of its own year.
  - A worker with another income gets the form, which used to fail. The kind of income is ticked when
    the form has one of the same name, and otherwise left for the employee.
  - The start of work in the tax year is 1 January for a worker who started in an earlier year.
  - Without a tax profile, "no other income" stays unticked. Where credit points are claimed is ticked
    only for a worker who has another income.
  
  In `Form101Data`, `otherIncome.hasOtherIncome` is optional, `otherIncome.types` is no longer required,
  `creditPointsAgainst` has no default, and `factsFromYear` is new.

- [#6207](https://github.com/Urigo/accounter-fullstack/pull/6207) [`984b7dc`](https://github.com/Urigo/accounter-fullstack/commit/984b7dc37d996bba0e3685364a5945f35f879a1a) Thanks [@Urigo](https://github.com/Urigo)! - Form 106 for tax year 2026 and later has the lines of the Tax Authority's edition of 12.2026:
  
  - A new line 8, income that is exempt under section 2(2) for a new immigrant or a veteran returning
    resident (`payments.exemptSection2_2`). The lines after it move down by one.
  - The number of reserve-duty days in the year before (`deductions.reserveDaysPreviousYear`).
    Accounter takes it from the year's tax profile.
  - Line 1.9 is marked as included in line 1, and there is no line for the recuperation day any more.
  
  Statements of 2025 and earlier stay as they were. An amount that the form of the year has no line for
  is refused. `form106PaymentLines(taxYear)` and `form106DeductionLines(taxYear)` replace
  `FORM_106_PAYMENT_LINES` and `FORM_106_DEDUCTION_LINES`.
  
  On all the forms, a section's heading stays on the page that its table starts on.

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

- [#6178](https://github.com/Urigo/accounter-fullstack/pull/6178) [`ab0fc87`](https://github.com/Urigo/accounter-fullstack/commit/ab0fc87194b34ae52a19cc463482cf38dd27f862) Thanks [@gilgardosh](https://github.com/gilgardosh)! - dependencies updates:
    - Added dependency [`@accounter/tax-form-pdf@workspace:^` ↗︎](https://www.npmjs.com/package/@accounter/tax-form-pdf/v/workspace:^) (to `dependencies`)

- [#6178](https://github.com/Urigo/accounter-fullstack/pull/6178) [`ab0fc87`](https://github.com/Urigo/accounter-fullstack/commit/ab0fc87194b34ae52a19cc463482cf38dd27f862) Thanks [@gilgardosh](https://github.com/gilgardosh)! - Form 1214 has a "form for signature": the tax authority's own PDF of the form, filled in from the
  very file that is transmitted, to download, print and sign. Every page carries a short identifier of
  that file, which can be downloaded from the same page. The new `@accounter/tax-form-pdf` package
  fills in official forms and checks what a filled form shows; the blank PDFs of 2024 and 2025 are in the repository. `read1214Records` reads a file field
  by field.

- [#6227](https://github.com/Urigo/accounter-fullstack/pull/6227) [`e119ab4`](https://github.com/Urigo/accounter-fullstack/commit/e119ab44668456e3fec03170ecae5ab8239aaaf2) Thanks [@Urigo](https://github.com/Urigo)! - Form 126 counts the children at home of a sole parent (הורה יחיד) as the layout says: in fields 80ב
  to 80ז, and out of those again in fields 80יג to 80יז.
  
  They were in 80יג to 80יז only, so a child who turned 18 was in no field at all. When the tax profile
  did not say that the worker gets the child allowance, or a father had married again, they were in the
  fields of any other parent (80ח to 80יב) instead.

- [#6025](https://github.com/Urigo/accounter-fullstack/pull/6025) [`e191d7b`](https://github.com/Urigo/accounter-fullstack/commit/e191d7b18834af9b2a61a259d9d6d36990a749a2) Thanks [@Urigo](https://github.com/Urigo)! - Form 106 covers the whole year: months that were not paid through a payroll run are taken from their
  salary records, with the tax, contributions and deposits as recorded.
  
  Form 101 claims children in the section the form gives the parent: section 7 for a married woman and
  for a single parent who receives the child allowance, section 8 for every other parent. Section 5
  (a spouse without income) is no longer ticked from the tax profile, since it also needs the spouse
  to be of retirement age, disabled or blind.
  
  When the employer's deduction file number is not set, downloading a form says what is missing and
  who sets it.

- [#6208](https://github.com/Urigo/accounter-fullstack/pull/6208) [`f1d471b`](https://github.com/Urigo/accounter-fullstack/commit/f1d471b71a5bd857dee613a95c03e4ac67ac0709) Thanks [@Urigo](https://github.com/Urigo)! - - **Section 14 can start on a later date**: An employee's pension account now takes the day section
    14 starts to apply, in the Funds tab and in `addEmployeeFundAccount` (`section14From`). Without a
    date it applies from the first day of work, as before.
  - **Pension files**: The monthly pension file states that date to the fund. Until now it could only
    say "from the start of employment" or "not signed". For a month before the date it says "not
    signed", and so does the file of a training fund, which holds no severance pay.
  - **Vacation reserve**: Severance is added to the employer costs once section 14 applies, by the end
    of the reserve's year.
  - **`@accounter/israeli-payroll-forms`**: A pension file with section 14 `from-date` or `no-longer`
    is refused without its date, which the fund requires.

- [#5829](https://github.com/Urigo/accounter-fullstack/pull/5829) [`eef008a`](https://github.com/Urigo/accounter-fullstack/commit/eef008a6e5e8a2d143848f98258cab5fba4a3e13) Thanks [@Urigo](https://github.com/Urigo)! - Declare class fields instead of constructor parameter properties, so the package compiles with
  `erasableSyntaxOnly`. No change to the public API.

- [#5813](https://github.com/Urigo/accounter-fullstack/pull/5813) [`54d0bc8`](https://github.com/Urigo/accounter-fullstack/commit/54d0bc8fb9d2a88fb5a504c4fd78208eacce5235) Thanks [@Urigo](https://github.com/Urigo)! - Build with TypeScript 7.1 (`tsc` 7.1.2). The emitted JavaScript is unchanged apart from where a few
  comments land; declaration files differ only in union member order and quote style.
- Updated dependencies [[`ab0fc87`](https://github.com/Urigo/accounter-fullstack/commit/ab0fc87194b34ae52a19cc463482cf38dd27f862)]:
  - @accounter/tax-form-pdf@0.1.0
