# Payroll in Accounter: design

Accounter already books salaries, but the numbers come from a spreadsheet exported by external
payroll software and uploaded to each salary charge. This feature moves payroll itself into
Accounter: every worker and the history of their terms is kept here, the month is calculated here
from Israeli law, the payroll provider (or the owner) reviews a preview, and the approved run fills
the salary charge directly.

The calculation lives in a standalone package, `@accounter/israeli-payroll`, so other software can
use it too. Accounter adds storage, screens, permissions, PDFs and bookkeeping around it.

> This repository is public. Everything here is generic: no real people, salaries or companies.

## Parts

| Part                                                    | Where                                                        |
| ------------------------------------------------------- | ------------------------------------------------------------ |
| Payroll rules, calculator, Form 102/106/126 data, audit | `packages/israeli-payroll` (new, published)                  |
| Law-change watch                                        | `packages/israeli-payroll/src/law-watch` + weekly action     |
| PDF rendering of Forms 101, 106, 126, 102 and payslips  | `packages/israeli-payroll-forms` (new, published)            |
| Storage, GraphQL API, permissions                       | `packages/migrations`, `packages/server/src/modules/payroll` |
| Screens                                                 | `packages/client/src/components/payroll`, `.../employees`    |

## Workers

One list of everyone the business pays, in four kinds. `employees` stays the table, keyed by the
worker's business (financial entity) as today, with an `employment_type`:

| Kind                          | Paid through            | What Accounter keeps                                      |
| ----------------------------- | ----------------------- | --------------------------------------------------------- |
| `ISRAELI_EMPLOYEE`            | Payroll run (this work) | Everything below                                          |
| `FOREIGN_EMPLOYEE_PROVIDER`   | Deel or another EOR     | Contract, provider, start/end, monthly cost from invoices |
| `FOREIGN_CONTRACTOR`          | Deel or direct invoices | Contract, rate, currency, provider                        |
| `CONSULTANT` (Israeli or not) | Invoices                | Contract, rate, VAT status                                |

Deel workers link to `deel_workers` by contract, so their costs keep coming from the Deel sync.

### What an Israeli employee needs, with history

Everything that changes over time is effective-dated (`effective_from` month, newest wins), so any
past month can be recalculated exactly as it was:

- **Personal**: name, national id, birth date (under-18 and retirement-age rules), gender, address,
  email, phone, health fund (קופת חולים, for Form 101), bank account, residency,
  controlling-shareholder status (בעל שליטה).
- **Employment terms** (`employee_terms`): start/end date, job percentage, monthly or hourly, base
  salary, global overtime, recurring allowances and benefits (car, phone, meals, travel), which
  components are pensionable, work days per week.
- **Funds** (`employee_fund_accounts` + terms): pension fund and policy, training fund and policy,
  employee / employer / severance percentages, section 14 and the day it starts to apply, fund start
  dates.
- **Tax profile per year** (`employee_tax_profiles`, Form 101 facts): marital status, children with
  birth dates and custody, disabled children, single parent, sole parent, share in the cost of
  children who live with the other parent, combat reserve days in the previous year, alimony to a
  former spouse, degrees, discharged soldier, new immigrant, eligible town, other income and tax
  coordination (תיאום מס) certificates, credit points granted by the Tax Authority, signed Form 101
  document.
- **Monthly inputs** (`payroll_month_inputs`): work days, vacation, sickness and reserve-duty days
  (submitted by the employee, approved by the owner), one-off payments (bonus, differences), benefit
  values, other-employer salary for coordination, reserve-duty pay from Bituach Leumi.
- **Leave balances** (`employee_leave_balances`): an employee's vacation and sick day balances at
  the end of a month, such as the opening balance from the previous payroll provider's last payslip.

### Vacation and sick days

Each `salaries` row records the month's days accrued, taken and (vacation only) redeemed for pay,
and the month-end balance when it is known; `source` says who wrote the row. An imported row has
days taken and, unless the spreadsheet has a balance line, no balance. A payroll-engine row has all
of them.

The balance before a month is walked forward from the latest known one: a row with a balance, an
opening balance (which wins a tie), or the start of work when the records reach back to it. Each
later row adds its accrual (the recorded one, or the statutory one for the seniority year, job share
and work days a week) and subtracts what was taken and redeemed. A monthly employee's start month
earns only the part of the month they were employed in, rounded to the half day, as payslips do; an
hourly month is not prorated, since its hours already count only the days worked. Days are full
working days of the employee's week: a part-timer accrues by job share and takes full days. When no
balance can be reached, the balance is unknown, never 0. The payroll engine and the vacation reserve
(`vacationReserveSchedule`) share this walk (`salaries/helpers/leave-balance.helper.ts`); the
reserve values the year-end balance at a full-time day's wage checked against the December salary
record (hourly staff: the higher of the 3-month and 12-month average hourly pay). A business can
turn on the employer's costs on that pay in its admin context
(`vacationReserveIncludeEmployerCosts`), from the December record or a flat rate; they are off by
default, so the reserve is the vacation pay alone, as before.

## Payroll run

1. **Preview** for a month: the calculator runs every active Israeli employee from the previous
   month's year-to-date state and the month inputs. Nothing is stored except the preview itself.
2. **Review**: the owner or the payroll provider (accountant role) reviews payslips, Form 102
   totals, fund deposits and transfers, sees a diff against the previous month and every audit
   warning, comments, and approves.
3. **Finalize**: the approved run is stored (`payroll_runs`, `payslips`), and its numbers are
   written to `salaries` rows for the month's salary charge. That replaces the spreadsheet upload;
   the ledger keeps working unchanged. The MASAV salary file and Bituach Leumi / tax payment amounts
   come from the same run. The ledger's salary expense and the payslip's `employer_cost` differ
   legitimately by expense reimbursements: payroll counts them, and a `salaries` row cannot hold
   them.

A run made outside Accounter (as today) can still be imported, so history from another payroll
system becomes the starting year-to-date state.

### Attaching the payroll of a month that was already paid

A salary charge with no salary records gets the payroll of its month without anyone choosing the
charge: when that payroll (the month's approved run, else a calculation) pays exactly what the
charge paid, storing the charge's ledger finalizes it onto the charge. The payslips, the salary
records and the refund links are written in one transaction.

- **Only a ledger that is stored does it**: `regenerateLedgerRecords`, or opening a charge with no
  ledger, which stores its first one. Queries generate ledgers too, to compare them with the stored
  ones (the charge's validation and balance, the charges with ledger changes, the ledger lock check,
  the VAT report's other charges, the R&D ruling report). For such a charge they calculate the same
  payslips, show the ledger that attaching them gives, and store nothing.
- **The business owner or the accountant does it**, in the app. Finalizing a run by hand, the step
  above, stays the owner's. For an AI agent, storing the ledger of such a charge is refused with a
  message that says who can do it: a ledger stored without the salaries would be wrong, and would
  keep the charge from getting them when one of the two opens it.
- **The earlier months of the tax year come first.** Income tax and its credits add up over the
  year, so a payslip carries the year-to-date amounts of the months before it, and finalizing keeps
  them for good. A month is not attached while one of its workers has no payslip or salary record of
  an earlier month of the year that they were employed in, or when such a month was stored only
  after the run was approved. The charge's calculated payroll says which month it is, and for whom
  when others have it (`EARLIER_MONTH_MISSING`); a charge that the payroll pays exactly is refused a
  ledger until then, for the reason above. `regenerateLedgerRecords` generates the salary charges of
  one call oldest month first.

A business that starts using Accounter in the middle of a year enters the earlier months as salary
records, by hand or from a file, before the first month is finalized; those count as stored. So does
a record with no pay, for a month a worker was employed in and earned nothing. A month that was
finalized without one of its workers takes no more records. Then the owner finalizes the rest of the
year by hand, which is not held back, and the audit reports those payslips.

The payroll run page tells the owner and the accountant before that, while the month can still be
recalculated: which earlier months of the year are missing, and for whom
(`PayrollPreview.missingMonths`). The preview is calculated when the page opens, for a stored run
too, so a month entered after the run was calculated is in the preview and not in the run. The page
compares the two and asks to recalculate the run. The dialog that fills a salary charge from an
approved run says both in short and links to the page, because the owner can finalize from it
without opening the page.

### A month stored after a later one was finalized

A month can be finalized by hand without an earlier one, and the earlier one stored afterwards. A
finalized payslip does not change, so the next payslip that is calculated makes up for the month, by
itself. For example, someone started in June on 15,000 a month, and July was finalized without June.
July then has the tax brackets and credit points of two months for the income of one, and withholds
135 instead of 1,335. Once June is stored, August withholds 2,533 instead of 1,333, and from
September every month is a regular one.

- **The year ends as if the month had been counted in time.** The year-to-date amounts of a month
  start from the latest payslip before it, and every stored month of the tax year that this payslip
  does not count is added to them (`buildYtdState`). Each payslip lists the months it counts
  (`countedMonths`). For one stored before the list was kept, they are read from its Bituach Leumi
  history.
- **Credit points are not counted twice.** With the facts of Form 101, a payslip applies the points
  of the whole year until then, less those applied before it. So the payslip that left the month out
  already took its points, and only the month's income, tax and deposits are added. Points that are
  set for each month, by the tax authority or a certificate, have no such catch-up, and are added
  with the month.
- **Bituach Leumi is not cumulative**, so what was reported for a month stays. The month joins the
  history that a later bonus is spread over, unless it paid nothing: the spreading rules leave out
  months that were not worked.
- **The payslip says which month it makes up for**, in its warnings and on the printed payslip,
  because its tax can be far from a regular month's. The payroll run page says so before the month
  is approved (`PayrollPreview.lateMonths`). The month is then attached to its salary charge by
  itself, like any other.
- **Only a later month of the same tax year can make up for it.** After December, or once the worker
  has left, the audit reports that nothing does.

The vacation and sick days of such a month are not added to the balances of the later payslips.

### Expenses refunded with the salary

An employee who paid an expense for the business out of pocket (a taxi on a business trip, say) is
often refunded with the next salary (Hebrew: החזר הוצאות). The refund is not pay: it is not taxed or
insured and is not in the gross; it only raises the transfer above the net salary. The accounting
has two sides:

- The charge of the expense books its invoices: the expense is debited and the employee credited.
  The employee stays owed there.
- The salary charge transfers the refund with the net salary. The employee is debited the refund on
  top of the net salary, which closes what the expense charge left owed.

`salary_reimbursements` links the two, per employee: a salary charge, an employee, the charge of the
expense, and the amount refunded. The salary charge page lists the employees' expenses still owed by
other charges (from their stored ledgers) and records one as "refunded here"; a payroll run whose
payslip has refund lines links them when it is attached to its charge, if the employee's open
expenses come to the refund. With the link:

- the payroll check expects each employee's transfer to be the net salary plus the refunds;
- the salary ledger splits a salary batch by those amounts, and lets the employee stay open by
  exactly the refund (any other gap is reported);
- the expense charge's ledger lets the employee stay open.

The salary charge suggests an expense only where it fits: for an employee whom the charge paid more
than the net salary and the refunds already linked, no larger than that extra, and from the year
before the salary's month. A charge without salary records is compared with its month's calculated
payroll instead.

### Reserve duty pay and voluntary deductions

Two lines of a payslip have columns of their own on a salary record:

- `reserve_duty_pay` (Hebrew: תגמולי מילואים): pay for days of reserve duty. It is part of the gross
  and of the salary expense; Bituach Leumi refunds the employer later, on a charge of its own.
- `voluntary_deductions` (Hebrew: ניכויי רשות): deductions from the net that settle what the
  employee owes the employer, such as an advance repaid. The record's net (`direct_payment_amount`)
  is still the net salary; the payroll check expects the transfer to be the net less these
  deductions. The ledger credits the employee the full net, so the smaller transfer leaves the
  deduction to close the debit of the advance, which the advance's own charge booked. The employee
  may stay open by exactly that.

A payroll run's finalized payslips fill both columns.

### A net below zero

A month on unpaid leave can have deductions and no pay: the pension deposits go on, and the
employee's share of them comes to a net below zero. Nothing is transferred for it. The salary ledger
debits the employee, who stays open by it, and the payroll check does not lower a salary batch by
it. A later salary collects it with a voluntary deduction, which closes the debit.

### Rounding of the Bituach Leumi payment

Every payslip rounds its own contributions to whole shekels, and Form 102 the total of them, so the
payment can differ by a shekel or two from the salary records. The payroll check accepts up to a
shekel per salary record, and the salary ledger closes the same difference to the balance
cancellation tax category. More than that stays open as an error.

## Reports to authorities and funds

- **Uniform pension file** (ממשק אחיד, mandatory for every employer since 1 February 2025): the
  monthly deposit file per fund, generated from the approved or finalized run. Accounter does not
  send it: the employer uploads it to the fund's employer site or to a clearing house.
  - The file names the fund by its approval number and its managing company number, which the owner
    enters on the page of the pension and training funds. A fund without them gets no file.
  - It states the transfer that paid the fund: the date and bank reference entered when the files
    are generated, or else those of the transfer on the run's salary charge (to the fund itself, or
    to all the funds together). Before either is known it has the last day to pay, the 15th, and a
    reference made of the employer, the fund and that day.
  - The employer's contact person, with a mobile number, and bank account come from the payroll
    settings; the email, mobile number and birth date of each employee from their worker page. The
    file is not produced without them.
- **Bituach Leumi online report** (section 355): the monthly Form 102 plus the per-employee file,
  controlling shareholders listed in their own column.
- **MASAV salary file** (`@accounter/masav-generator`) for the net salaries.

## Forms

Form 101 is a draft. Accounter prints what it stores, in its own layout. The employee checks it,
copies it to the [official form](https://www.gov.il/he/service/itc101) and signs that one by hand.
An electronic Form 101 needs Tax Authority approval of the software, which this project does not
have, so the signed official form is the record.

Section ג of the draft lists the children who have not turned 19 in the tax year, with their birth
date, custody and child allowance. Accounter does not store their names or ID numbers, so the
employee writes those. A health fund that is not filled in on the worker's profile is left empty as
well.

The marital status, children, other income and requests for credit come from the tax profile of the
form's year. Employees need the draft in January, often before that year has a profile. The draft
then takes the latest earlier profile, says on the page which year the facts are of, and asks the
employee to check them. It leaves out what is given for one year only: reserve days in the previous
year and tax coordination certificates.

Without any profile up to that year the draft says nothing about children or other income. Only the
draft goes back a year: a payroll calculation still needs a profile of its own year.

The draft asks only for credit that still runs in the form's year. A new year's profile starts from
the facts of the year before, so it too can hold a credit that has ended:

- A degree, a discharge from the army and immigration give credit points for a few years. The
  calculator's rules say whether they still do.
- The requests of a single parent (6) and of a sole parent (9) need a child under 19 at home.
- A child who turns 18 is counted in request 7 only. Request 8 has no box for that age.

A sole parent claims the children at home in both request 7 and request 8. The official form has no
request for a returning resident, so the draft has none. Credit points that the Tax Authority
granted to one are entered in the tax profile, for payroll.

The credit after a discharge from the army depends on the length of the service, which the tax
profile may not have:

- **Payroll gives no credit points without it, and does not guess.** Once the months of service are
  entered, the next payslip makes up for the earlier months of the tax year. So the payslip warns in
  the 36 months after the discharge, and until the end of the tax year in which they end.
- **The draft still asks for the credit**, and leaves the start of service for the employee to
  write.

Section ד asks for the start of work in the tax year, so an employee who started in an earlier year
gets 1 January.

Accounter does not print on the official forms:

- The [terms of use of gov.il](https://www.gov.il/he/pages/gov_terms_of_use) ask for written consent
  to publish copies, so the blanks are not in this public repository. They are flat PDFs, without
  fields to fill in.
- The official Form 106 says that it is not meant for an employer who calculates salaries with a
  computerised system. Accounter is such a system, so its Form 106 has a layout of its own.

From stored data: Form 101 (pre-filled draft), Form 106 (annual statement per employee), Form 126
(employer annual report: data file and summary PDF), Form 102 (monthly), and the payslip itself.
Rendering is in `@accounter/israeli-payroll-forms` with pdf-lib and an embedded Hebrew font.

Forms 106 and 126 cover months that were not paid through a payroll run from their salary records,
as recorded, so a year gives the same form whether it was paid by payroll runs, outside them, or
both. Form 126 follows the Tax Authority's layout for tax year 2025, the latest published, and is
written in the bytes both authorities take: visual Hebrew in code page 862.

Form 106 covers the months that have a finalized payslip or a salary record. When it is downloaded,
the screen names the months it leaves out: those that are over, that the worker was employed in, and
that have no recorded pay. In early January that is often December. A year with no recorded pay has
no Form 106.

Its lines are those of the official edition that came out for its tax year, so a statement of an
earlier year stays the same when it is printed again. The form for 2026 has two new lines: the
number of reserve-duty days in the year before, which comes from the year's tax profile, and the
income that is exempt for a new immigrant or a veteran returning resident (section 2(2)). Accounter
does not record that exemption: the second line stays empty, and such pay is counted in line 1.

One file format serves three reports, chosen on the screen. Each has its own code in the file, and
another code when it corrects a report that was already sent. Accounter makes the file; a person
uploads it.

| Report                    | Goes to                         | Covers          | Due                       |
| ------------------------- | ------------------------------- | --------------- | ------------------------- |
| `ANNUAL`                  | Tax Authority and Bituach Leumi | the whole year  | April 30 of the next year |
| `BITUACH_LEUMI_YEAR`      | Bituach Leumi                   | the whole year  | January 18                |
| `BITUACH_LEUMI_HALF_YEAR` | Bituach Leumi                   | January to June | July 18 of the same year  |

The authorities compare the monthly Form 102 reports with the employees' records of Form 126. Both
count the imputed income in the taxable wages, and Form 126 adds up whole shekels month by month, so
its yearly and monthly totals agree.

A salary record holds less than a payslip, so in those months Form 126 cannot tell apart or does not
know some fields. It does not guess them: the file comes with a warning per field, naming the
workers and months to check, and the screen shows the warnings under the download buttons.

| Field of the employee record                | From a salary record                                 | Otherwise                                                       |
| ------------------------------------------- | ---------------------------------------------------- | --------------------------------------------------------------- |
| 24, 25 months worked                        | the months with a record                             |                                                                 |
| 26 regular pay                              | gross pay and the imputed income, less 32, 33, 40א   |                                                                 |
| 27 car use value                            |                                                      | unknown: part of the one total of imputed income, so in 26      |
| 32, 33, 40א taxed deposits                  | worked out from the deposits and the yearly ceilings |                                                                 |
| 85, 86, 89 to 93, 99א deposits, their wages | the deposits, and their rates for the wages          |                                                                 |
| 95 disability insurance                     |                                                      | unknown: part of the pension deposit, so in 86                  |
| 116 income tax, 124 and 125 deductions      | as recorded                                          |                                                                 |
| 117 surtax                                  |                                                      | unknown when the pay passes the threshold                       |
| 126, 127 pay up to and above the ceiling    | gross pay and the imputed income, month by month     | a bonus counts in its own month, not where it was spread        |
| 133א the employer's Bituach Leumi           | as recorded                                          |                                                                 |
| 5 to 18, 23 and 131 personal details        |                                                      | the worker; without them a worker with only records is left out |
| 19 to 21 the spouse                         |                                                      | stored nowhere, so a warning names the married workers          |
| 40ב all the imputed income                  | the taxable salary less the gross pay                |                                                                 |
| 52 to 72, 80 what credit points are for     |                                                      | the tax profile                                                 |
| 87 number of pension funds                  | the funds of the deposits                            |                                                                 |
| 130 main or secondary employer              |                                                      | the tax profile; from a payslip, the rate it used               |
| 134 extra pay (bonus, convalescence)        | as recorded                                          |                                                                 |
| 22 job type, 115 coordination, 122ה         |                                                      | the tax profile                                                 |
| 77, 78 credit points                        |                                                      | what the tax profile entitles to, not what was given            |
| 50, 51ב convalescence reduction             |                                                      | stored nowhere                                                  |

The records of the months (type 50) come from the same sources: gross pay with the imputed income,
income tax, and Bituach Leumi and health with the employer's share.

## Market comparison

`docs/payroll/market-research.md` surveys Israeli payroll software and lists the features worth
having, with sources. Digital payslips need the employee's written consent (2017 regulations), so
self-service records that consent.

## Self-service for employees

An owner invites an employee (`employee` role) linked to their own worker record (`business_users` →
`employees.user_id`). The employee sees only their own profile, payslips, forms and fund deposits,
and enters their vacation and sickness days for the month. Every payroll query checks the link on
the server; nothing relies on the client hiding data.

An employee without days off reports that too, with one click, so the owner can tell "none" from
"not reported yet". A month counts as reported once the employee logged a day, typed totals, said
that there were none, or confirmed the days that the owner entered (`submitted_at` of the month
inputs). What the owner enters is not the employee's report, and neither is the removal of the last
logged day. A report that equals the approved days keeps the approval; any other goes back to the
owner. The payroll month lists who has not reported (`unreportedWorkers` of `payrollPreview`): the
employees on that month's payroll, without those already paid for it.

The preview and a run count submitted days before they are approved, and the payslip warns of it.

The invitation is emailed if the server has an email provider. If it has none, the invite dialog
shows the link once, to copy and send; the server keeps only a hash of the token. When the email
already signs in to the business (the owner adding themself as a worker, say), no invitation is
made: such a member could not accept one, since they already have a membership, so the worker is
linked to their login at once. Only a login whose address was verified counts.

## Audit

`auditPayroll` in the package re-runs stored history against the rules and lists findings: wage
below minimum, pension below the mandatory minimum, credit points that do not match the year's tax
profile, missing training-fund excess, Bituach Leumi band misuse, tax that does not follow the
cumulative method, year totals that do not match Form 106, and so on. The audit screen shows them
per employee and month.

Both the audit and the payroll month screen link to the salary charge of the month: the charge its
salary records are on, or, while there are none, the salary charge its payments date to the month
(`payrollMonthSalaryCharges`).

Months not paid through a payroll run are checked from their salary records. Months with no records
are listed as unchecked. A month whose records repeat the previous month's field for field is
flagged (`SALARY_RECORDS_COPIED`): that usually means it was copied and never corrected from its
payslips. Fixed salaries can repeat for real, so the flag needs three or more employees, or a
one-off amount (a gift, convalescence pay, days of vacation or sickness) that repeats too.

A finalized payslip whose year-to-date amounts leave out a month that its worker was employed in is
flagged (`YTD_MONTH_MISSING`): nothing was stored of that month when the payslip was calculated. The
finding is a warning until a later payslip makes up for the month, and then names that payslip. The
one that makes up for it is checked against the amounts it was calculated from, so the audit finds
wrong tax in the payslips that are off and not in the one that corrects them.

## Law changes

The package carries its parameters per year with official sources. A weekly GitHub Action fetches
those sources, compares them with the package, and opens an issue with the differences, so a rate
change becomes a reviewed pull request rather than a silent update.
