# @accounter/israeli-payroll-forms

Renders Israeli payroll forms and payslips as PDFs, and writes the monthly and annual report files,
from structured data:

| Output                                                      | Function                                | Returns                   |
| ----------------------------------------------------------- | --------------------------------------- | ------------------------- |
| Form 101, employee card and tax-relief request (pre-filled) | `renderForm101(data)`                   | `Promise<Uint8Array>` PDF |
| Form 106, annual statement to the employee                  | `renderForm106(data)`                   | `Promise<Uint8Array>` PDF |
| Form 102, monthly report of withholding and Bituach Leumi   | `renderForm102(data)`                   | `Promise<Uint8Array>` PDF |
| Payslip (Wage Protection Law, section 24)                   | `renderPayslip(data)`                   | `Promise<Uint8Array>` PDF |
| Form 126 annual file (fixed width, 966-byte records)        | `generateForm126File(data)`             | `string`                  |
| Form 126 summary, to check the file before sending it       | `renderForm126Summary(data)`            | `Promise<Uint8Array>` PDF |
| Pension uniform employer interface (ממשק מעסיקים) XML       | `generatePensionDepositFile(data)`      | `string`                  |
| Bituach Leumi monthly per-employee sheet (CSV)              | `generateBituachLeumiMonthlyFile(data)` | `string`                  |

The functions are pure: data in, bytes or text out. Nothing here computes payroll (see
`@accounter/israeli-payroll` for that), talks to a government site or sends anything.

> **The official forms remain the reference.** The PDFs are our own clean A4 renderings of the
> forms' content, not the Tax Authority's or Bituach Leumi's printed forms. Every PDF says so in its
> footer. Where a form must be filed or signed on the official blank (Form 101 in particular, unless
> the employer has an approved digital 101), use these as a pre-filled draft to check and copy from.

## Usage

```ts
import { writeFileSync } from 'node:fs'
import {
  encodeReportFile,
  generateForm126File,
  PayrollFormValidationError,
  renderPayslip
} from '@accounter/israeli-payroll-forms'

try {
  writeFileSync('payslip-2026-03.pdf', await renderPayslip(payslipData))
  // the bytes to upload: Hebrew in code page 862
  writeFileSync('126-2025.txt', encodeReportFile(generateForm126File(form126Data)))
} catch (error) {
  if (error instanceof PayrollFormValidationError) {
    console.error(error.issues) // [{ path: 'employees[2].id', message: 'fails the Israeli ID check digit' }, ...]
  }
  throw error
}
```

Complete, synthetic inputs for every function are in `scripts/example-data.ts`.
`yarn workspace @accounter/israeli-payroll-forms examples` writes every output to `examples-out/`
(git-ignored).

- **Every problem at once.** Each function validates its input first and throws
  `PayrollFormValidationError` with an `issues` list (path and message), so a whole run can be fixed
  in one pass. The `validate*` functions run the same checks without rendering.
- **What is checked:** required fields, Israeli ID check digits (employees, spouses, children,
  companies), deduction-file numbers (9 digits starting with 9), dates (`YYYY-MM-DD`), months
  (`YYYY-MM`), non-negative amounts, and the sums a form states: a payslip's gross is the sum of its
  payments and its net is gross minus deductions; a Form 102 column's wages split into reduced, full
  and above-maximum add up to its total; a 126 file has all twelve months and no employee twice.
- **Amounts are shekels** (numbers, two decimals). The 126 file writes whole shekels, rounded.
- **PDF metadata:** title, subject (`Form 101 2026`, `Payslip 2026-03`...), keywords (form, year and
  ID numbers), producer `@accounter/israeli-payroll-forms`, language `he-IL`. Pass
  `{ creationDate }` as the second argument for reproducible output.

### Mapping from `@accounter/israeli-payroll`

The input types are defined here, so this package has no dependency on the calculator. Field names
follow the forms' codes and labels, which is also what the calculator's builders produce:

- `buildForm106(...).values` → `Form106Data.payments` / `deductions`: `salary` → `taxableSalary`
  (158/172), `taxWithheld` → `incomeTaxWithheld` (042), `employeePensionDeposits` →
  `employeePensionContribution` (045/086), `insuredIncome` (244/245), `employerPensionDeposits` →
  `employerPensionContributionsTotal` (248/249), `trainingFundSalary` (218/219),
  `convalescenceReduction` → `recuperationReduction` (011/012, until tax year 2025).
- `buildForm102(...)` → `Form102Data.nationalInsurance.{regular, controllingShareholders, other}`
  (columns 1–3) and `incomeTax`. The calculator gives NI and health as one `contributions` figure
  per column; this form prints them separately.
- `buildForm126(...)` → `Form126Data`: `months[]` maps one to one (`taxableSalaries` → `totalWages`,
  `nationalInsuranceAndHealth`, employer's share included), and each employee's 106 values go into
  `employees[].amounts` keyed by the 126 field they are written to (table below). The credit points
  of a 106 are the sum of the months; the 126 file takes them divided by 12.

## Form 101

Sections א–י of the 2026 form (11.2025 edition): employer, employee, children, income from this
employer, other income, spouse, changes during the year, the 16 exemption and credit requests of
section ח, tax coordination (ט) and the declaration (י). Only the requests the data asks for are
ticked.

Section ג lists the children who have not turned 19 in the tax year, and requests 7 and 8 count them
by age. A child's `name` and `id` can be left out: they print as empty cells, for the employee to
write. An empty `children` list prints as "no children to report", so leave `children` out when it
is not known whether there are any.

Section ח prints the requests as they are passed, so leave out a credit that gives no points in the
tax year. A sole parent (request 9) claims the children at home in both request 7 and request 8.
Request 4 is for a new immigrant only: the form has no request for a returning resident. Leave out
`dischargedSoldier.serviceStart` when it is not known: request 14 then has a blank to write it in.

Leave out `employee.healthFund` when it is not known: the field stays empty, for the employee to
fill in. `{ member: false }` prints that the employee is not a member of a health fund.

The start date of section ד is the start of work in the tax year: pass 1 January for an employee who
started in an earlier year. The field's name asks for a date in the tax year. The Tax Authority's
instructions for filling the form do not mention this case.

Leave out of `otherIncome` what is not known, and its boxes stay empty for the employee to tick: an
empty object says neither that there is other income nor that there is none. The boxes about credit
points and fund deposits are only for an employee who has other income, and are never ticked for one
who has none.

When the family details, other income and requests for credit were given for an earlier year, pass
that year as `factsFromYear`. The form then says so and asks the employee to check them.

The page says that it is a draft: the employee checks it, copies it to the official form and signs
that one.

## Form 106

The lines of the 106 with their Form 1301 codes printed next to each amount, registered spouse's
code first (`158/172`). Amounts that are part of line 1 (car, overtime, reimbursed expenses...) are
marked as "included".

The lines are those of the official edition that came out for the statement's tax year:

- **2026 and later: the edition of 12.2026.** What it adds is about benefits that began in 2026: a
  new line 8 for income that is exempt for a new immigrant or a veteran returning resident, which
  moves the lines after it down by one, and the number of reserve-duty days in the year before. It
  marks line 1.9 as included in line 1. It has no line for the recuperation day any more, which was
  deducted from salaries in 2024 and 2025.
- **2025 and earlier: the edition of 1.2026.** A statement that is printed again stays as it was.

An amount that the form of the year has no line for is refused, so that it does not go missing on
the page.

The page leaves out lines 3.1 and 3.2 (a capitalised pension), 10 to 12 (securities under section
102 and the gain from them), 13 (the field and months of entitlement of a foreign worker), and the
notes to the employer on how to fill the form in.

The codes, per the official form and Form 1301 for 2026:

| Code    | Line                                                    | `Form106Data` key                                        |
| ------- | ------------------------------------------------------- | -------------------------------------------------------- |
| 158/172 | Salary and other payments taxed at regular rates        | `payments.taxableSalary`                                 |
| 218/219 | Salary for training-fund deposits                       | `payments.trainingFundSalary`                            |
| 248/249 | Employer deposits to pension funds, severance included  | `payments.employerPensionContributionsTotal`             |
| 244/245 | Insured income                                          | `payments.insuredIncome`                                 |
| 197/198 | Special salary for a soldier, section 11(ג)             | `payments.soldierSpecialSalary`                          |
| 139/183 | Eilat resident: income from personal exertion in Eilat  | `payments.eilatIncome`                                   |
| 068/069 | Industrial shift pay                                    | `payments.industrialShiftPay`                            |
| 209     | Exempt pension / grants / other exempt payments         | `payments.otherExempt`                                   |
| 258/272 | Taxable pension and grants                              | `payments.pensionTaxable`                                |
| 214/314 | Income after death / taxable death grant                | (line 6)                                                 |
| 109/309 | Exempt under section 9(5)                               | `payments.exemptSection9_5`                              |
| 039/047 | Exempt under section 2(2) (from 2026)                   | `payments.exemptSection2_2`                              |
| 042     | Income tax withheld, surtax included                    | `deductions.incomeTaxWithheld`                           |
| 135/180 | Self-employed pension deposits, deduction (section 47)  | `deductions.selfEmployedPensionDeduction`                |
| 268/269 | Self-employed pension deposits, credit (section 45א(ה)) | `deductions.selfEmployedPensionCredit`                   |
| 036/081 | Life insurance                                          | `deductions.lifeInsurance`                               |
| 140/240 | Survivors' pension insurance                            | `deductions.survivorsInsurance`                          |
| 045/086 | Employee pension deposits as a salaried member          | `deductions.employeePensionContribution`                 |
| 037/237 | Donations to approved institutions                      | `deductions.donations`                                   |
| 003/027 | Reserve-duty days in the year before (from 2026)        | `deductions.reserveDaysPreviousYear`                     |
| 011/012 | Convalescence day (until 2025) / temporary salary cut   | `deductions.recuperationReduction`, `temporarySalaryCut` |
| 030/089 | Bituach Leumi deducted from a pension                   | `deductions.pensionerNationalInsurance`                  |

`form106PaymentLines(taxYear)` and `form106DeductionLines(taxYear)` give the full list as printed.

## Form 102

The monthly report as one page: employer and period, the Bituach Leumi columns (1 regular employees,
2 controlling shareholders, 3 others) with wages split into the reduced and full rate, NI and
health, the controlling-shareholder detail the form asks for, income tax withheld, and the amount to
pay. `form102Totals(data)` returns the totals.

## Payslip

Every detail section 24 of the Wage Protection Law and its schedule require: employer (name,
address, deduction file, company number), employee (name, ID, address, employee number, start date,
seniority, job and department, grade, pay basis, job percent), work days and hours at the workplace
and actually worked, regular hourly value, each payment with quantity, rate and amount (benefits in
kind and payments for earlier periods marked), gross, each deduction (tax, NI, health, each fund
with its basis and rate, others), net, employer contributions to each fund, the bases for tax, NI
and pension, year-to-date totals, vacation and sick-day balances (previous, accrued, used, balance),
credit points and their value, marginal tax rate, payment method and account, and the minimum wage
for the period. One A4 page for a typical payslip.

## Form 126 file

`generateForm126File(data)` writes the annual employer report as the Tax Authority's fixed-width
file: record 10 (employer), one record 20 per employee (sorted by ID), record 30 (totals of the
records 20), record 40 (employer summary) and one record 50 per month (1–12, plus 13–16 when used).
Each record is 964 characters and CR LF (966 bytes). Turn the string into the bytes to upload with
`encodeReportFile(text)`: code page 862, which the layout calls "ASCII NEW CODE" (`'windows-1255'`
is the other option).

Layout per **"מבנה קובץ 126 לשנת המס 2025"** dated 14.01.2026
(<https://www.gov.il/BlobFolder/service/report126/he/Service_Pages_Income_tax_annual-report-2026_126-2025-ACC.pdf>;
the 2024 edition is
<https://www.gov.il/BlobFolder/service/report126/he/Service_Pages_Income_tax_annual-report-2024_Income-tax-126-2024-ACC.pdf>).
`FORM_126_LAYOUTS` exports the position tables; a test checks each covers 1–964 exactly once. Check
a file before sending it with the Tax Authority's logical tests:
<https://www.gov.il/he/service/logical-tests-for-reports-126-856>.

- N fields: right-aligned, zero-padded; a negative amount carries `-` in its first position.
- A/AN fields: text with Hebrew is in visual order at the right end of the field, so the string
  reads left to right as the characters stand on the page (`כהן` is `ןהכ`), and digits in it keep
  their order. Other text starts at the field's first position. Space-padded, Latin upper-cased,
  niqqud removed. Characters outside Hebrew letters, Latin, digits and basic punctuation are
  rejected.
- Yes/no fields are 1 or 2, never 0: `creditFlags` that are absent are written as "no".
- Field 24 (months worked) is `N` for all twelve, otherwise the month numbers. Field 39 is computed
  as fields 26–38 plus 40א (`form126EmployeeTotal`). Field 40ב, the benefits charged to the
  employee, is fields 27, 30, 32 and 33 unless `allowances` is given. Field 77 is the credit points
  weighted over the year × 100. Record 30 field 22 is `44`, field 23 `בדיקה`, field 24א the number
  of records in the file.
- Fields 80ב–80יז count the children by age. The children at home of a sole parent (הורה יחיד) are
  in two groups: with those of a married woman or a recipient of the child allowance (80ב–80ז), and
  again out of those as the children of one parent (80יג–80יז).
- The totals of record 40 are sums of the amounts as the monthly records state them, rounded one by
  one. They have to agree with the employees' records: field 30ד is the difference.
- Bituach Leumi takes the same file. `nationalInsuranceReport.period` says which of its reports it
  is: `1` January to June (due 18 July), `2` the whole year (due 18 January), `3` the whole year,
  final (due 30 April, the file that also goes to the Tax Authority); `21`, `22` and `23` correct
  them.

`Form126EmployeeAmounts` keys and the field each is written to:

| Key                          | Field | Key                               | Field |
| ---------------------------- | ----- | --------------------------------- | ----- |
| `regularPayments`            | 26    | `creditPointsValue`               | 78    |
| `carBenefit`                 | 27    | `womenEmploymentLawPensionSalary` | 84    |
| `expenseReimbursement`       | 28    | `pensionSalary`                   | 85    |
| `overtime`                   | 29    | `employerPensionBenefits`         | 86    |
| `disabilityInsuranceExcess`  | 30    | `pensionFundsCount`               | 87    |
| `pensionExcess`              | 32    | `employeePensionContribution`     | 89    |
| `trainingFundExcess`         | 33    | `trainingFundSalary`              | 90    |
| `specialRatePayments`        | 34    | `employerTrainingFund`            | 91    |
| `industrialShiftReducedTax`  | 36    | `employeeTrainingFund`            | 93    |
| `industrialShiftRegularTax`  | 37    | `employerPensionSeverance`        | 99א   |
| `exemptPayments`             | 38    | `donations`                       | 109   |
| `exemptSection9_5`           | 40    | `marginalRatePercent`             | 114   |
| `taxedSeveranceContribution` | 40א   | `incomeTaxWithheld`               | 116   |
| `lifeInsurance`              | 45    | `surtax`                          | 117   |
| `recuperationReduction`      | 50    | `nationalInsurance`               | 124   |
| `survivorsInsurance`         | 51    | `healthInsurance`                 | 125   |
| `creditPoints` (× 100)       | 77    | `nationalInsuranceIncome`         | 126   |

The JSDoc on each key in `src/files/form126.ts` names its field; the table above is a selection.

`renderForm126Summary(data)` prints the same data for review: the employer, the file's totals next
to the totals of the monthly (102) reports with the difference, the records 50, and a line per
employee.

## Pension uniform employer interface (ממשק מעסיקים)

`generatePensionDepositFile(data)` writes the monthly deposit report ("דיווח שוטף", interface
type 12) of the Capital Market, Insurance and Savings Authority's uniform employer interface,
version **006**, as XML (UTF-8). Since 1.2.2025 every employer reports its pension and training-fund
deposits this way. The XML follows the XSD `mimshak_maasikim_shotef_xsd_schema_006.xsd`
(<https://www.gov.il/BlobFolder/dynamiccollectorresultitem/info_0030/he/mimshak_maasikim_shotef_xsd_schema_006.xsd>),
and the example output validates against it with `xmllint --schema`.

- One `PirteiHaavaratKsafim` per deposit (one fund, one transfer), one `PirteiOved` per employee,
  one `PirteiHafrashot` component per kind: `employee` (2), `employer` (3), `severance` (1),
  `self-employed` (4), `disability-employee` / `disability-employer` (5 / 6), `other-employee` /
  `other-employer` (7 / 8). A training fund takes only employee and employer components.
- `fundCode` is the fund's 30-digit code (company number, plan, track); the recipient defaults to
  the fund's managing company (its first nine digits).
- `section14` states section 14 of the Severance Pay Law for every employee: `from-start` (1), from
  the start of employment; `from-date` (2), from a later date; `not-signed` (3), also for a training
  fund, which holds no severance pay; `no-longer` (4), not since a date. `from-date` and `no-longer`
  need that date in `section14Date`. The codes follow a payroll vendor's table for employers
  (<https://www.malam-payroll.com/en/ממשק-מעסיקים-גרסה-5/>).
- Optional elements the XSD marks nillable are written as `xsi:nil="true"`; elements are in the
  XSD's order. `ReshumatSgira` (the closing record) carries the counts and sums.
- `pensionDepositFileName(data)` builds the file name of the spec's Appendix ו: recipient type and
  ID, sender ID, `EMPONG`, `000`, the interface version, a timestamp, a sequence and `.DAT`
  (production) or `.TST` (test).

Sources: the XSD above; the authority's circulars on the interface update of 28.9.2025
(<https://www.gov.il/BlobFolder/dynamiccollectorresultitem/notice_2025_46/he/____uniform_protocol_update_28.9.2025%20%5BPDF%5D.pdf>)
and 26.3.2026
(<https://www.gov.il/BlobFolder/dynamiccollectorresultitem/regulation-legislation26326/he/uniform_protocol_update_26.3.2026%20[PDF].pdf>);
the questions and answers on the employer obligation
(<https://www.gov.il/BlobFolder/dynamiccollectorresultitem/notice-2024-118/he/questions_answers.pdf>).

## Bituach Leumi monthly per-employee report

Since 2024 employers report wages per employee every month alongside Form 102 (section 355 of the
National Insurance Law; "דיווח חודשי מקוון", the "קובץ 100" upload of the employer portal,
<https://b2b.btl.gov.il/BTL.ILG.Payments/WageInfo.aspx>). **Bituach Leumi has not published that
file's layout for software vendors**; it is given to registered vendors only. So
`generateBituachLeumiMonthlyFile(data)` writes **a CSV of the documented fields, not the upload
format**: per employee the month, deduction file, ID, name, birth and start dates, job type and
percent, days and hours, regular wages, additional payments, wage differences, exempt payments,
notice pay, NI wages split into the reduced band and above the maximum, NI and health deducted,
vacation and sick days, main/secondary employer and controlling shareholder; then a totals row. Use
it to enter or check the report in the portal. `BITUACH_LEUMI_MONTHLY_COLUMNS` lists the columns.

## Not verified against the source

The PDFs follow the forms' content; these points of the files could not be confirmed and are the
first to check against the official checker or a real submission:

**Form 126 file**

The layout leaves these open. They follow a 2025 file that payroll software wrote and both
authorities accepted:

- Whole-shekel amounts, and the record order 10, 20, 30, 40, 50.
- Hebrew in visual order at the right end of the field, in code page 862.
- Which unset numbers are blank and which are zeros, and the fillers that hold zeros (types `NB` and
  `FN` in `src/files/form126-layout.ts`).
- House number written as a letter or space then four digits.
- Record 10 fields 23א/23ב (Bituach Leumi report period and contract), which Bituach Leumi circular
  1463 describes and the 126 spec does not.
- Field 79 (יחידות מס, tax units) as `300` for every employee. The layout does not explain it.
- Fields 16 and 17 (the date the marital status changed, and the status before) as 1 January and the
  same status, for a status that did not change during the year.
- Field 71 (runs a household with another person) as 2 unless `jointHousehold` is `false`. The
  layout has 1 for no and 2 for yes, the opposite of the other questions, and only a single parent
  has to state the 1.

Still open:

- The file name (the spec gives none).
- Record 10 field 6 (number of sub-units) as 1 when `branchNumber` is set, else 0; record 30 field
  11 and record 40 field 30ג.
- A January to June report: whether July to December need their monthly records, as zeros.
- The tax-year 2026 layout is not yet published; the 2025 one is used.

**Pension interface**

- The XSD was read from two identical copies on GitHub (nivsade/lyn-xml-validator and
  GuyMishan/AlphaBACKEND), because gov.il blocks automated downloads; their SHA-256 match.
- Version 006 changes take effect on 26.7.2026; funds may still expect 005 before then.
- The direction code at the start of the file name (`205` to a fund's managing company, `003` to the
  clearing house, `006` from a service bureau) and the default recipient.
- That every fund accepts UTF-8 (the XSD allows it; some older guides show Windows-1255).

**Bituach Leumi monthly report:** the upload layout is not public (see above).

**Form 102:** no official blank of the current form was found. The structure follows Bituach Leumi's
2007 notice on the form's columns and its 2026 rates letter to employers ("אגרת למעסיק לשנת 2026");
the split of the columns is partly from secondary sources. Service page:
<https://www.gov.il/he/service/socialsecuritypaymentforemployees>.

**Form 106:** the order of the 197/198 spouse pair, which is not on Form 1301. The accessible
version of the 12.2026 edition differs from the print version: it still has the recuperation day,
and not the reserve-duty days. The lines here follow the print version. Form 1301 for 2026 has the
reserve-duty days too (line 74, among the credit points).

## Sources

- The rules for an electronic Form 101 for 2026, which go through the form field by field:
  <https://www.gov.il/BlobFolder/service/itc-application-for-electronic-101/ar/IncomeTax_employers-info-120126-1.pdf>
- Form 101 (11.2025):
  <https://www.gov.il/BlobFolder/service/itc101/he/Service_Pages_Income_tax_annual-report-2024_itc101.pdf>
- Form 106 (12.2026; the edition of 1.2026 is no longer at this address):
  <https://www.gov.il/BlobFolder/service/itc-106/en/Service_Pages_Income_tax_itc106.pdf>; Form 1301
  for 2026:
  <https://www.gov.il/BlobFolder/service/reporting-and-payment-2026-annual-tax-report-for-individuals/he/Service_Pages_Income_tax_annual-report-2027_itc1301-2026.pdf>;
  the exemption of line 8, Income Tax Circular 7/2026:
  <https://www.gov.il/BlobFolder/service/tax-relief-new-immigrants/he/IncomeTax_hozer-7-2026-acc.pdf>
- Form 126 layout and checker: see [Form 126 file](#form-126-file).
- Payslip: Wage Protection Law, 1958, section 24 and its schedule:
  <https://he.wikisource.org/wiki/חוק_הגנת_השכר>
- Pension interface and Bituach Leumi: see their sections.

## Hebrew text

Reordering for display (`toVisual`) and the embedded Noto Sans Hebrew font come from
[`@accounter/tax-form-pdf`](../tax-form-pdf/README.md), which this package re-exports `toVisual`,
`resolveLevels`, `detectDirection` and `hasRtl` from. Latin letters, digits and punctuation are in
the PDF standard Helvetica. Only the glyphs used are embedded in each PDF.

## Development

```bash
yarn workspace @accounter/israeli-payroll-forms test --run
yarn workspace @accounter/israeli-payroll-forms typecheck
yarn workspace @accounter/israeli-payroll-forms build
yarn workspace @accounter/israeli-payroll-forms examples # writes examples-out/
```

All names, ID numbers, files and accounts in the tests and examples are made up (the ID numbers are
check-digit valid, such as 000000018).
