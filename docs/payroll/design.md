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
  email, phone, bank account, residency, controlling-shareholder status (בעל שליטה).
- **Employment terms** (`employee_terms`): start/end date, job percentage, monthly or hourly, base
  salary, global overtime, recurring allowances and benefits (car, phone, meals, travel), which
  components are pensionable, work days per week.
- **Funds** (`employee_fund_accounts` + terms): pension fund and policy, training fund and policy,
  employee / employer / severance percentages, section 14, fund start dates.
- **Tax profile per year** (`employee_tax_profiles`, Form 101 facts): marital status, children with
  birth dates and custody, disabled children, single parent, degrees, discharged soldier, new
  immigrant, eligible town, other income and tax coordination (תיאום מס) certificates, credit points
  granted by the Tax Authority, signed Form 101 document.
- **Monthly inputs** (`payroll_month_inputs`): work days, vacation, sickness and reserve-duty days
  (submitted by the employee, approved by the owner), one-off payments (bonus, differences), benefit
  values, other-employer salary for coordination, reserve-duty pay from Bituach Leumi.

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

## Reports to authorities and funds

- **Uniform pension file** (ממשק אחיד, mandatory for every employer since 1 February 2025): the
  monthly deposit file per fund, generated from the finalized run.
- **Bituach Leumi online report** (section 355): the monthly Form 102 plus the per-employee file,
  controlling shareholders listed in their own column.
- **MASAV salary file** (`@accounter/masav-generator`) for the net salaries.

## Forms

Form 101 is generated as a pre-filled form for the employee to check and sign. Issuing an electronic
Form 101 needs Tax Authority approval of the software, which this project does not have, so the
signed form stays the record.

From stored data: Form 101 (pre-filled for the employee to sign), Form 106 (annual statement per
employee), Form 126 (employer annual report: data file and summary PDF), Form 102 (monthly), and the
payslip itself. Rendering is in `@accounter/israeli-payroll-forms` with pdf-lib and an embedded
Hebrew font.

## Market comparison

`docs/payroll/market-research.md` surveys Israeli payroll software and lists the features worth
having, with sources. Digital payslips need the employee's written consent (2017 regulations), so
self-service records that consent.

## Self-service for employees

An owner invites an employee (`employee` role) linked to their own worker record (`business_users` →
`employees.user_id`). The employee sees only their own profile, payslips, forms and fund deposits,
and enters their vacation and sickness days for the month. Every payroll query checks the link on
the server; nothing relies on the client hiding data.

## Audit

`auditPayroll` in the package re-runs stored history against the rules and lists findings: wage
below minimum, pension below the mandatory minimum, credit points that do not match the year's tax
profile, missing training-fund excess, Bituach Leumi band misuse, tax that does not follow the
cumulative method, year totals that do not match Form 106, and so on. The audit screen shows them
per employee and month.

## Law changes

The package carries its parameters per year with official sources. A weekly GitHub Action fetches
those sources, compares them with the package, and opens an issue with the differences, so a rate
change becomes a reviewed pull request rather than a silent update.
