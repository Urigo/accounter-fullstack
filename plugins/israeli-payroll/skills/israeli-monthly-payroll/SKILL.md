---
name: israeli-monthly-payroll
description:
  Pay an Israeli small business's monthly payroll after the payroll accountant sends the payslips,
  the pension report and Form 102 — reconcile them, prepare the salary and pension batches at Bank
  Hapoalim Business, pay Bituach Leumi (and the bi-monthly income-tax withholding when due), then
  send the pension confirmation back to the accountant. The human signs every payment. Use when the
  user says "payroll", "salaries", "משכורות", "pay salaries for October", or the accountant's
  monthly payroll email arrives.
---

Run the monthly payroll payments described in: $ARGUMENTS

This is the generic process. A business that runs it every month should keep its own details (who
the accountant is, which email thread, the business account, which funds are training funds, a log
of past runs) in a private personal skill on top of this one, never in this repository.

## Who does what

- **The human** logs in to every site, types every SMS or one-time code, and presses every send,
  sign and pay button. The agent prepares each screen and stops on the confirmation page.
- **The agent never types a bank account number.** Batches are duplicated from last month, so the
  beneficiaries and their accounts come from the bank. If a beneficiary's account changed, the human
  edits it.
- The agent ticks terms or privacy checkboxes, and fills the business's email and phone into a
  government form, only if the user has said it may. Otherwise it asks.
- **Print dialogs freeze Claude in Chrome.** Never click a "print" (הדפסה / הדפסת אישור) button; ask
  the human to press it. Prefer a "show PDF" link that opens in a tab.
- Use a new tab of the agent's own tab group. A login in a tab the user opened does not carry over.

## 0. Inputs

The payroll accountant sends, usually by email in one thread per month:

- payslips (תלושים), one per employee;
- the pension payments report (תשלומי גמל): fund, bank, branch, account and amount per fund;
- Form 102 (טופס 102): the Bituach Leumi and health-insurance deductions, and the income-tax
  withholding, of the month;
- often later, a payroll summary spreadsheet (ריכוז נתוני שכר).

Read the email body as well: it says whether income tax is due this month and any one-off items (a
bonus, a travel reimbursement, a correction).

Leave days usually go the other way first: the employer collects them from the employees early in
the month and sends them to the accountant before the payslips are made.

## 1. Read the business's registration ids from Accounter

Do not hardcode tax ids. If the Accounter MCP server is connected, read them with `accounter_query`:

```graphql
query AdminBusinesses {
  allAdminBusinesses {
    id
    name
  }
}
```

then, with the id of the business being paid:

```graphql
query PayrollIds($id: UUID!) {
  adminBusiness(id: $id) {
    withholdingTaxCompanyId
    withholdingTaxAnnualIds {
      year
      id
    }
    socialSecurityDeductionsId
    socialSecurityEmployerIds {
      year
      id
    }
  }
}
```

- `socialSecurityDeductionsId` is the Bituach Leumi employer file number (מס' תיק ניכויים): the
  company tax id followed by `00`, 11 digits, for example `12345678900`. The 9-digit company id
  alone is rejected by the payment form.
- `socialSecurityEmployerIds` holds the employer id (מזהה מעסיק) per year. Use this year's. If this
  year's is missing, ask the user or the accountant, and offer to add it with `updateAdminBusiness`
  once they have it.
- `withholdingTaxCompanyId` and `withholdingTaxAnnualIds` are the income-tax withholding file (תיק
  ניכויים במס הכנסה) and its yearly ids. The same rule applies to a missing year.

## 2. Reconcile, then get the user's approval

Build one table and show it before touching the bank:

- **Salaries**: per employee, net pay (נטו לתשלום) from the payslip. Compare with last month's
  salary batch and explain every difference (a one-off item, a change in hours, rounding of a shekel
  or two in tax).
- **Pension**: for each fund in the pension report, check that its amount equals the sum, over the
  employees in that fund, of the employee deduction for that fund (ניכויי חובה), the employer
  contribution (קופ"ג מעסיק, or קה"ל מעסיק for a training fund) and the monthly severance (פיצויים
  חודשי).
- **Bituach Leumi**: the amount actually payable on Form 102 (תשלום בפועל).
- **Income tax**: the withholding amount, if this is a month it is paid.
- **Leave days**: the usage on each payslip (ניהול העדרויות → ניצול) matches what the employees
  reported.

Wait for an explicit approval of the table.

## 3. Bank Hapoalim Business: salaries and pension

Open `https://biz2.bankhapoalim.co.il/`; the user logs in.

**First switch the account selector to the business account.** A user with a personal account at the
same bank may land on it, and every payment page uses the selected account. Check the debit account
again on every confirmation screen.

**Salaries**: לשלם משכורות → SMS step-up (the user) → open last month's batch → שכפול (duplicate) →
answer כן to copying the amounts → set each employee's סכום להעברה to this month's net pay → check
the batch total against the table → המשך → on the confirmation screen check the debit account → the
user presses "חתימה והעברה לביצוע".

**Pension**: העברות במקבץ ש"ח → last month's pension batch → שכפול → כן → rename the batch for this
month (for example `Funds Oct 26`) → set each line's פרטי העברה to say what it is and for which
month (for example `Pension 10/26`, `Training Fund 10/26`) → check every amount and destination
account against the pension report → המשך → the user signs. The success page has "הצג PDF": that PDF
is the confirmation the accountant needs (step 6).

### Salaries as a MASAV file (optional)

Instead of editing last month's batch, the salaries can go to the bank as one MASAV credit-transfer
file (קובץ זיכויים), built with
[`@accounter/masav-generator`](https://github.com/Urigo/accounter-fullstack/tree/main/packages/masav-generator).
Use this only when all of these hold; otherwise duplicate the batch as above:

- MASAV, through the bank, has given the business its institution code (8 digits) and its sending
  institution code (5 digits), and the bank's MASAV file upload is enabled on the business account.
- A first small upload has shown that the bank accepts the file, Hebrew names included.
- The user keeps a list of the employees' bank, branch, account and ID numbers and has checked it.
  The script reads the accounts from that list. The agent does not type them and does not copy them
  from the payslips.

Then:

1. Write a short script that calls `generateMasavCreditFile` (the package README has an example):
   one payment per employee with the net pay from the approved table in agorot
   (`Math.round(shekels * 100)`), the payroll month as `periodFrom` and `periodTo`, and the employee
   number as `reference`.
2. Check the result before anyone uploads it: `paymentCount` is the number of employees,
   `totalAgorot` is the approved salaries total, and every entry in `warnings` (for example two
   payments to the same account) is explained. A `MasavValidationError` lists every bad field at
   once; fix the input, not the output.
3. The user uploads the file in the bank's site. Compare the bank's preview (count, total, debit
   account) with the table, then the user signs.

The pension funds stay a regular batch.

A business current account at zero is not by itself a problem: many business accounts cover an
overdraft from a linked deposit automatically. Mention a negative balance; do not move money to
cover it unless the user asks.

## 4. Bituach Leumi (every month)

The accountant has already filed the report, so use the payment-only form, not the one that files
the report again:

`https://b2b.btl.gov.il/BTL.ILG.Payments/ChovDochMaasikInfo.aspx` (תשלום דוח או חוב)

1. לתשלום באמצעות האתר → privacy confirmation → "תשלום עבור דו"ח שנרשם בביטוח לאומי" (payment for a
   registered report).
2. מס' תיק מעסיק: `socialSecurityDeductionsId` (11 digits). מזהה מעסיק: this year's
   `socialSecurityEmployerIds`. סוג אוכלוסיה: תושבי ישראל. תקופה: the payroll month. סכום: the Form
   102 amount, whole shekels.
3. Choose bank transfer → terms → the user presses "ביצוע תשלום".
4. On the gov.il voucher page choose "תשלום בבנק", give the business's email and phone (an inbox
   that Accounter's email ingestion reads works well: the receipt lands in the books), accept the
   terms, pick Bank Hapoalim (the logo with the red diamond) → business customers (כניסה ללקוחות
   עסקיים).
5. At the bank, **check that the line "התשלום יתבצע בחיוב חשבון" names the business account** → המשך
   → the user signs.
6. The success page links to the Form 102 payment confirmation in a new tab. Its print button opens
   a print dialog: the user presses it, not the agent.

## 5. Income-tax withholding (when due)

Small employers often report and pay income-tax withholding every two months, with the even month's
salaries; the accountant's email says when it is due. Pay the Form 102 income-tax amount to the
withholding file (`withholdingTaxCompanyId`, with this year's `withholdingTaxAnnualIds`) through the
Tax Authority's online payment on gov.il, with the same rules: the user signs, check the debit
account. This skill does not walk through those screens yet; record them in your personal layer
after the first run, and contribute the generic part back here.

## 6. The day after: report back to the accountant

Reply in the month's payroll thread with the pension batch PDF (העברות במקבץ ש"ח → the batch → הצג
PDF) as the confirmation of payment to the pension funds (אישור תשלום לקופות הגמל), plus any open
questions from the reconciliation. Create it as a draft; the user sends it.

When the payroll summary spreadsheet arrives, it can be imported into Accounter's salary records
with the `insertSalaryRecordsFromFile` mutation, attached to the month's payroll charge.

## Watch for

- The bank's beneficiary list, not the payslip, is the source of truth for employees' accounts:
  payslips often leave the bank fields blank or show an old account. Raise a mismatch with the
  accountant; do not change a beneficiary yourself.
- An amount that does not reconcile is a question for the accountant, not something to round away.
- Keep names, amounts, ids and account numbers out of anything public, including this file.
