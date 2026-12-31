# @accounter/israeli-payroll

Israeli payroll calculation for any employer: gross to net, employer cost and the year-to-date
state, month after month, the way Israeli payroll software computes it. It also builds the data of
Forms 102, 106 and 126, audits payslips made elsewhere, and includes labor-law calculators (minimum
wage, convalescence, sick pay, annual leave, severance).

Every law parameter for 2021–2026 lives in `src/rules/years/`, each with the official source it was
read from (`SOURCES`). A weekly law watch checks those sources for changes.

The package has no dependencies and is all pure functions. It makes no network calls, except the law
watch's injectable fetcher.

## Usage

```ts
import { calculateMonths, calculatePayslip, runPayrollMonth } from '@accounter/israeli-payroll'

const employee = {
  id: 'emp-1',
  gender: 'female',
  birthDate: '1990-06-15',
  startDate: '2024-03-01'
} as const

const january = calculatePayslip({
  employee,
  month: '2026-01',
  payItems: [{ code: 'BASE_SALARY', amount: 20000 }],
  form101: { gender: 'female', children: [{ birthYear: 2024 }] },
  funds: {
    pension: { employeePct: 6, employerPct: 6.5, severancePct: 8.33 },
    trainingFund: { employeePct: 2.5, employerPct: 7.5 }
  }
})

// the next month starts from January's year-to-date state
const february = calculatePayslip({ ...sameInputs, month: '2026-02', ytd: january.ytd })

// or a whole sequence, carrying the state for you
const year = calculateMonths(monthsOfInputs)

// every employee for one month: payslips, Form 102, fund deposits, bank transfers, payments
const run = runPayrollMonth('2026-02', inputsWithTheirYtd)
```

A payslip result holds:

- the earnings, benefits, deductions and employer contributions, as lines;
- gross, taxable and insurable income;
- income tax, with its method, the months counted, credits and surtax;
- Bituach Leumi and health, with the category, bands and spreading;
- pension and training-fund amounts;
- the taxable excesses (שווי) of employer deposits;
- net salary, net to pay and employer cost;
- `warnings` and the next `ytd`.

Invalid input throws `PayrollInputError`, whose `issues` lists every problem at once. A year without
rules throws `PayrollRulesError`, unless `options.rules.allowFallbackToLatestYear` is set: then the
latest year is used and a `RULES_FALLBACK` warning says so. Rules for a new year can also be passed
in with `options.rules.yearRules`.

### API

| Export                                                                                                                | What it does                                                                                                                     |
| --------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `getRules(month, options?)`, `getYearRules`, `RULES_VERSION`, `SUPPORTED_YEARS`, `YEAR_RULES`, `SOURCES`              | The law parameters in force in a month (brackets, credit point, BL bands and rates, ceilings, minimum wage…), with their sources |
| `calculatePayslip(input)`, `calculateMonths(inputs, initialYtd?)`                                                     | One payslip, or a sequence that carries the year-to-date state                                                                   |
| `runPayrollMonth(month, inputs)`                                                                                      | A payroll month: payslips, Form 102, fund deposits, bank transfers, what the employer pays                                       |
| `buildForm102(month, payslips)`                                                                                       | Form 102: BL columns computed on summed wages, plus the income-tax part                                                          |
| `buildForm106({ employee, taxYear, payslips })`, `FORM_106_CODES`                                                     | Form 106 values, keyed by their Form 1301 field codes                                                                            |
| `buildForm126({ taxYear, employees })`                                                                                | Form 126 records 10, 20, 50 and 30 as data (writing the fixed-width file is left to the caller)                                  |
| `auditPayslips(history)`, `auditPayslip(entry)`                                                                       | Recalculates recorded payslips and lists what breaks the rules                                                                   |
| `PAY_ITEM_CATALOG`, `payItemFlags`, `BENEFIT_CATALOG`, `carBenefitValue`                                              | How each pay item is treated: paid, taxable, insurable, pensionable, a BL additional payment, minimum wage                       |
| `creditPointsFromForm101`, `catchUpCreditPoints`, `annualCreditPoints`, …                                             | Credit points from Form 101 facts, line by line                                                                                  |
| `cumulativeIncomeTax`, `surtax`, `pensionCredit`, `fixedRateIncomeTax`, `bracketTax`, …                               | Income-tax building blocks                                                                                                       |
| `blCategory`, `blBands`, `blContributions`, `spreadAdditionalPayment`, `retirementAge`, …                             | Bituach Leumi building blocks                                                                                                    |
| `employerDepositExcess`, `checkPensionObligations`, `MANDATORY_PENSION`                                               | Taxable deposit excesses and the pension extension order                                                                         |
| `minimumWage`, `checkMinimumWage`, `convalescencePay`, `sickPay`, `accrueSickDays`, `annualLeaveDays`, `severancePay` | Labor-law calculators                                                                                                            |
| `runLawWatch`, `defaultWatchTargets`, `checkTarget`, `formatReport`, `updatedSnapshot`                                | The law watch (below)                                                                                                            |

## The rules

Money is rounded to whole shekels, as payroll software prints it; pass `options.rounding: 'agora'`
for agorot.

**Income tax: cumulative method.**

- Each month, the tax due for the year to date is the brackets × the months counted, applied to the
  year's taxable income. Credits come off it: credit points, the 45א pension credit, an
  eligible-town credit and the tax of a coordinated other job. Surtax is added.
- The year-to-date credits are rounded to the money unit before they come off, as payslips print
  them.
- The month's tax is that amount less the tax already withheld. A year of payslips therefore
  withholds exactly the annual liability.
- The months counted start in January, or in the month employment started.
- `options.taxMethod: 'monthly'` treats every month on its own.
- 2026: payroll kept the 2025 brackets in January and February, then applied the wider 2026 brackets
  from March, retroactively to January. This is `payrollTransition` in the 2026 rules; pass
  `ignorePayrollTransition` to use the law's brackets from January.

**Surtax.** 3% of the income above the annual threshold × months / 12, inside the cumulative
calculation.

**Section 45א pension credit.**

- 35% of the employee's pension deposits, cumulative over the year.
- Deposits count up to 7% of the insured income, which is capped at the monthly cap × the months.

**Employer-deposit excesses (שווי), cumulative.** The month's taxable part is the year-to-date
excess, rounded, less what earlier payslips booked:

- year-to-date excess = Σ deposits − min(Σ exempt share × wage, months × exempt share × cap).

The three excesses:

| Excess                                         | Exempt share | Wage cap                                |
| ---------------------------------------------- | ------------ | --------------------------------------- |
| Training fund                                  | 7.5%         | 15,712                                  |
| Employer pension and disability, section 3(ה3) | 7.5%         | 2.5 × the average wage (34,423 in 2026) |
| Severance                                      | —            | the annual ceiling (45,600 in 2026)     |

Each excess has a method option (`cumulative`, `monthly` or `off`) and an override for following
another system's figure. Excesses are insurable by default.

**Bituach Leumi and health.**

- Rates and bands come from each year's BTL employer circular. 2025 has two periods: the January
  rates, and the raised ones from February.
- Rounding: the employee total and health are rounded separately, and national insurance is the
  difference. The employer share is rounded on its own.
- Categories come from the circulars: regular, controlling shareholder, under 18, retirement age to
  70 (with a women's row), and old-age pensioners. Each maps to its Form 102 column.
- Women's retirement age follows BTL circular 1544.
- Ages switch in the birthday month (`ageTransition: 'monthAfter'` is the alternative).
- `bituachLeumi.noReducedBand`: the employee has another, main employer that applies the reduced
  band. The employer here keeps its own reduced band by default (`employerKeepsReducedBand`).
- In a partial month (a joiner or a leaver), the reduced band applies in full, as payroll software
  reports it on Form 102. `prorateReducedBandInPartialMonth` prorates it by calendar days.
- **Spreading additional payments** (regulation 5, from 2014):
  - A bonus, 13th salary, convalescence pay or similar of at least 25% of the minimum wage is
    divided equally over the payment month and up to 11 earlier months worked, across tax years.
    Holiday gifts are not spread (as observed in payroll software).
  - Contributions on the parts attributed to earlier months use those months' rates and maximum, and
    are paid in the payment month.
  - Wage differences with `relatesTo` go to their own months.
  - The year-to-date state keeps the last 11 months for this.
  - `blSpreading: 'fillToMax'` and `'none'` are the alternatives.

**Form 102.** Contributions are computed on each column's summed wages, as the form does, not by
adding up the rounded payslips. `payslipSum` is kept for reconciliation. Additional payments
(convalescence pay, bonuses, wage differences) are reported on their own, as payroll software files
them: `bituachLeumi` is the regular report (code 01), without them, and `additionalPayments` is the
report of additional payments (code 03), with them in full and the contributions on all their spread
shares. `bituachLeumi.totalContributions` is the month's total, of both reports.

**Credit points (Form 101).**

- Residents get 2.25 points (men) or 2.75 (women).
- Children:
  - the 2021, 2022–2023 and 2024+ parent tables;
  - the birth-year point that can be moved to the next year;
  - a disabled child;
  - single and sole parents, for the children who live with them;
  - a share in the maintenance of children who live with the other parent.
- Alimony to a former spouse, for an employee who has remarried.
- Degrees, under both the pre-2023 and the current rules.
- Discharged soldiers.
- New immigrants, under the pre-2022 and post-2022 (amendment 262) schedules.
- Combat reservists from 2026, by their days of combat reserve duty in the previous year: the
  temporary table of 2026–2027, and the permanent one from 2028.
- With Form 101 facts, the month applies whatever brings the year's points up to the entitlement to
  date. A late claim therefore becomes a one-month catch-up (`creditPointsCatchUp`).

**Tax coordination.**

- `combined`: the other salary joins the base, and its tax is credited.
- `fixedRate`: a certificate's rate.
- `maximumRate`: 47% plus surtax, for a secondary job without coordination (regulation 5(א)).

**Reserve-duty pay.** Taxable and insurable, but left out of the printed taxable income.

**Checks, as warnings:**

- the minimum wage, prorated by job percentage and partial month, with the youth rates;
- the pension extension order: 6 / 6.5 / 6% after 6 months, or 3 with an existing fund, from age 21
  for men and 20 for women;
- global overtime that is not pensionable;
- a negative net;
- a mid-year payslip without year-to-date state (`YTD_MISSING`).

**Labor law:**

- convalescence days and pay, including the 2024–2025 one-day reduction;
- sick days (1.5 a month, up to 90) and sick pay (day 1 unpaid, days 2–3 at half pay);
- annual leave on a 5-day or 6-day week;
- severance, including section 14 coverage (100% at 8.33%, 72% at 6%).

## Audit

`auditPayslips(history)` takes each month's inputs and the recorded figures, recalculates every
month, and returns issues with a severity. Each month is recalculated on the recorded history before
it, so one wrong month does not flag every later one. The issues it reports:

- tax withheld by the monthly instead of the cumulative method (`TAX_NOT_CUMULATIVE`);
- the reduced BL band applied, or not applied, by mistake (`BL_BAND_MISUSE`);
- a training-fund excess that was not taxed;
- credit points that do not match Form 101, per month and for the year;
- pay below the minimum wage, and pension below the minimum;
- every amount that differs from the recalculation by more than the tolerance (2 shekels).

## Law watch

```bash
yarn workspace @accounter/israeli-payroll law-watch [--update] [--report out.md] [--json out.json] [--strict]
```

**What it reads:**

- the BTL circulars index, rates, minimum-wage and average-wage pages;
- the current BTL circular, whose hash is compared with the stored one;
- Kol Zchut's pages on brackets, credit points, minimum wage, convalescence, 45א and 3(ה3);
- whether next year's BTL circular or Tax Authority booklet exists yet.

**What counts as a change:**

- a page no longer shows a value of the latest rules year;
- a watched document changed;
- something new was published, such as "לשנת 2027" on the index.

**Exit codes and the snapshot:**

- It exits 1 on a change. A page that could not be fetched is reported, but is not a change unless
  `--strict` is given (exit 2).
- Hashes are kept in `law-watch.snapshot.json`, which is git-ignored. A run records documents it
  sees for the first time. `--update` accepts every current document after a person has reviewed it.

`.github/workflows/israeli-payroll-law-watch.yml` runs it every week, and on demand:

- It keeps the snapshot in the Actions cache.
- When something changed, it opens an issue labelled `law-watch`, or comments on the open one, using
  only `GITHUB_TOKEN`.
- Running it by hand with `acknowledge` refreshes the hashes.

The network is reached only through the `fetcher` argument of `runLawWatch`, so the tests run
offline on fixture pages.

**When the law changes:**

1. Update or add `src/rules/years/yNNNN.ts`, citing the sources.
2. Bump `RULES_VERSION`.
3. Add tests for the new values.
4. Add a changeset.

## Sources

`SOURCES` lists every source with its URL. The primary ones:

- **Tax Authority:**
  - the monthly deductions booklets (לוח עזר) 2021–2026, including the April 2026 reissue;
  - the Form 106 instructions and the 126 file layout;
  - the Income Tax Ordinance and the withholding regulations.
- **Knesset laws:**
  - the 2022–2023 parent points;
  - amendments 262, 267 and 271;
  - the 2025 freeze;
  - the 2026 bracket law of 31.3.2026.
- **Bituach Leumi:**
  - employer circulars 1491, 1499, 1502, 1511, 1514, 1515 and 1522;
  - the 2026 employer letter;
  - the regulation 5 spreading rules;
  - general circular 1544 (women's retirement age);
  - the rates, minimum-wage and average-wage pages.
- **Labor law:**
  - the Sick Pay Law and the Annual Leave Law;
  - the pension extension order;
  - the section 14 general approval.

Kol Zchut and payroll-provider pages are cited as secondary sources. Rules that follow what payroll
software was observed to do, rather than a published text, cite `observed_payroll_software`.

## Known gaps and open questions

- **Not settled by a published text:**
  - **Reduced band in a partial month.** The full band follows payroll software (Tamal), as its Form
    102 shows it. BTL publishes no formula.
  - **Age switch.** Whether an age-based BL category (18, retirement age, 70) applies from the
    birthday month or the month after is an option, `ageTransition`.
  - **3(ה3) severance test.** Whether the severance excess is tested monthly or annually is not
    settled. It is cumulative here, like the other excesses.
  - **Spreading.** Regulation 5 spreading is the default. Payroll software sometimes does something
    else (`fillToMax`), so check against your provider.
- **Derived, not checked against a published figure:**
  - the 2026 convalescence rate (451.50) and the period it applies from;
  - the 6-day-week annual leave table.
- **Not implemented:**
  - the 126 fixed-width file writer;
  - Form 101 parsing;
  - section 46 donations and other personal credits that only a tax assessment applies;
  - shift and overtime-hour calculations;
  - the public sector;
  - salary attachments;
  - the BL several-employers refund.
- **Inputs, not calculations:** the eligible-town rate and ceiling are inputs. The 2024–2027
  ceilings vary by town.
- **2021 surtax.** The threshold is 647,640. The often-quoted 651,600 is 2020's.
