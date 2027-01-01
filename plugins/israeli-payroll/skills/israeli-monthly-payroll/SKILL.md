---
name: israeli-monthly-payroll
description:
  Pay an Israeli small business's monthly payroll — from a payroll run in Accounter or from the
  payslips, pension report and Form 102 an outside payroll accountant sends. Reconcile the numbers,
  prepare the salary and pension batches at Bank Hapoalim Business, pay Bituach Leumi (and the
  bi-monthly income-tax withholding when due), then close the month. The human signs every payment.
  Use when the user says "payroll", "salaries", "משכורות", "pay salaries for October", or the
  accountant's monthly payroll email arrives.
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

## 0. Where the month's numbers come from

Ask which of the two the business uses. Accounter has the month's payroll when
`payrollPreview(month: "2026-10")` lists payslips; `payrollRunFiles` has files once the owner has
generated them, which needs an approved run.

- **A. Payroll in Accounter.** Accounter calculates the month, the payroll provider reviews and
  approves it there, and the finalized run writes the salary records of the month's salary charge.
  The run also produces the files: Form 102, the Bituach Leumi report and a uniform pension file
  (ממשק אחיד) per fund.
- **B. An outside payroll accountant** sends, usually by email in one thread per month: payslips
  (תלושים), the pension payments report (תשלומי גמל: fund, bank, branch, account and amount per
  fund), Form 102 (טופס 102) and often later a payroll summary spreadsheet (ריכוז נתוני שכר). Read
  the email body too: it says whether income tax is due this month and any one-off items (a bonus, a
  travel reimbursement, a correction).

## 1. Read the business's registration ids from Accounter

Do not hardcode tax ids. If the Accounter MCP server is connected, read them with `accounter_query`.
Find the business, then read its ids:

```graphql
query AdminBusinesses {
  allAdminBusinesses {
    id
    name
  }
}
```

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
  payrollEmployerSettings {
    deductionFileNumber
    nationalInsuranceFileNumber
  }
}
```

- The Bituach Leumi employer file number (מס' תיק ניכויים) is 11 digits: the 9-digit deduction file
  followed by `00`, for example `12345678900`. `socialSecurityDeductionsId` holds it; with payroll
  in Accounter, `payrollEmployerSettings.nationalInsuranceFileNumber` overrides it when set. The
  payment form rejects the 9-digit number alone.
- `socialSecurityEmployerIds` holds the employer id (מזהה מעסיק) per year. Use this year's.
- `withholdingTaxCompanyId` (or `deductionFileNumber`) and `withholdingTaxAnnualIds` are the
  income-tax withholding file (תיק ניכויים במס הכנסה) and its yearly ids.
- If this year's id is missing, ask the user or the accountant, and offer to add it with
  `updateAdminBusiness` once they have it.

## 2. The month in Accounter (A only)

The agent can read a month's payroll but cannot run, approve or finalize it: those stay with the
owner and the payroll provider, in the app's Payroll screens.

1. **Month inputs.** Employees with a login enter their own vacation, sickness and reserve days, or
   report that they had none; the owner enters the rest (one-off pay, benefit values) and approves
   the inputs. Below, `unreportedWorkers` lists who has not reported yet and `unapprovedInputs` what
   is still waiting for approval.
2. **Preview.** Read the calculated month and every warning:

   ```graphql
   query PayrollMonth($month: String!) {
     payrollPreview(month: $month) {
       payslips {
         worker {
           name
         }
         netToPay
         pensionFundId
         pensionEmployee
         pensionEmployer
         severance
         trainingFundId
         trainingFundEmployee
         trainingFundEmployer
         warnings
       }
       totals {
         workerCount
         netToPay
         form102 {
           totalContributions
           incomeTax
         }
       }
       skippedWorkers {
         worker {
           name
         }
         reason
       }
       unapprovedInputs {
         worker {
           name
         }
       }
       unreportedWorkers {
         name
       }
       missingMonths {
         month
         workers {
           name
         }
       }
       lateMonths {
         month
         workers {
           name
         }
       }
       previousMonthDiff {
         worker {
           name
         }
         net
         previousNet
       }
     }
   }
   ```

   Before the run is approved or finalized, tell the user about `missingMonths` (earlier months of
   the tax year with no payslip or salary record): income tax adds up over the year, and finalizing
   keeps the amounts for good. Tell them about `lateMonths` too (earlier months that were stored
   only after a later month was finalized): this month's payslips make up for them, so their income
   tax and net pay can differ a lot from a regular month's.

   For a deeper check of past months, `payrollAudit(fromMonth, toMonth)` re-checks stored payslips
   against the rules.

3. **Review and finalize.** The owner creates the run and sends it to review; the payroll provider
   approves it; the owner finalizes it onto the month's salary charge. After that the numbers are
   fixed: if the preview and the run screen ever disagree, the run is right.
4. **Files.** Once the run is approved, the owner generates its files on the month's run screen
   ("Generate files"); `payrollRunFiles(month)` then lists them with their content (base64) or
   document id. `payrollForm(form: FORM_102, year, month)` returns the Form 102 PDF. Send each fund
   its uniform pension file the way the business does (through the payroll provider or the fund's
   employer portal). The pension file states the transfer that paid the fund, so have the owner
   generate the files after that transfer, with its date and bank reference. A skipped file comes
   with the reason, such as a fund without its approval number on the page of the pension and
   training funds.

## 3. Reconcile, then get the user's approval

Build one table and show it before touching the bank:

- **Salaries**: per employee, the amount to transfer: `netToPay` (A), or net pay (נטו לתשלום) from
  the payslip (B). Compare with last month's salary batch and explain every difference (a one-off
  item, a change in hours, rounding of a shekel or two in tax).
- **Pension**: per fund, the sum over its employees of the employee deduction, the employer
  contribution and the monthly severance (A: `pensionEmployee + pensionEmployer + severance`, or the
  training-fund pair for a training fund). For B, check that each fund's amount in the pension
  report equals that sum from the payslips (ניכויי חובה, קופ"ג מעסיק or קה"ל מעסיק, פיצויים חודשי).
- **Bituach Leumi**: A: `form102.totalContributions`. B: the amount actually payable on Form 102
  (תשלום בפועל).
- **Income tax**: A: `form102.incomeTax`. B: the withholding on Form 102. Only in a month it is
  paid.
- **Leave days**: the usage on each payslip (ניהול העדרויות → ניצול) matches what the employees
  reported.
- **Warnings**: every calculator warning, skipped worker and audit finding (A) is explained.

Wait for an explicit approval of the table.

## 4. Bank Hapoalim Business: salaries and pension

Open `https://biz2.bankhapoalim.co.il/`; the user logs in.

**First switch the account selector to the business account.** A user with a personal account at the
same bank may land on it, and every payment page uses the selected account. Check the debit account
again on every confirmation screen.

**Salaries**: לשלם משכורות → SMS step-up (the user) → open last month's batch → שכפול (duplicate) →
answer כן to copying the amounts → set each employee's סכום להעברה to this month's amount → check
the batch total against the table → המשך → on the confirmation screen check the debit account → the
user presses "חתימה והעברה לביצוע".

**Pension**: העברות במקבץ ש"ח → last month's pension batch → שכפול → כן → rename the batch for this
month (for example `Funds Oct 26`) → set each line's פרטי העברה to say what it is and for which
month (for example `Pension 10/26`, `Training Fund 10/26`) → check every amount and destination
account against the table → המשך → the user signs. The success page has "הצג PDF": the payment
confirmation (step 7).

### Salaries as a MASAV file (optional)

Instead of editing last month's batch, the salaries can go to the bank as one MASAV credit-transfer
file (קובץ זיכויים). Use it only when all of these hold; otherwise duplicate the batch as above:

- MASAV, through the bank, has given the business its institution code (8 digits) and its sending
  institution code (5 digits), and the bank's MASAV file upload is enabled on the business account.
- A first small upload has shown that the bank accepts the file, Hebrew names included.
- The employees' bank accounts in the file come from a source the user maintains and has checked.
  The agent does not type them and does not copy them from the payslips.

Where the file comes from:

- **A. Payroll in Accounter.** The run's files include a MASAV file (`payrollRunFiles(month)`, kind
  `MASAV`): each worker's `netToPay` to the bank account on the worker's record, with the MASAV
  codes from the payroll employer settings, all entered by the owner. The payment date is the 9th of
  the next month, or the day the file was made if that has passed. A worker with no bank account on
  file is left out of the file (the generate dialog lists who), and so is a worker with nothing to
  pay. The owner can regenerate the files from the month's run screen with another payment date.
- **B. An outside payroll accountant.** Write a short script around `generateMasavCreditFile` from
  [`@accounter/masav-generator`](https://github.com/Urigo/accounter-fullstack/tree/main/packages/masav-generator)
  (its README has an example): one payment per employee with the amount from the approved table in
  agorot (`Math.round(shekels * 100)`), the payroll month as `periodFrom` and `periodTo`, the
  employee number as `reference`, and the accounts read from the user's list. A
  `MasavValidationError` lists every bad field at once; fix the input, not the output, and explain
  every entry in `warnings` (for example two payments to the same account).

Then, whichever the source:

1. Check the file before anyone uploads it, without printing it: it holds names, ids and accounts.
   Read only its total record, the line that starts with `5`: positions 22–36 are the total in
   agorot and 52–58 the number of payments. They must equal the approved salaries total and the
   number of employees paid. A shortfall means someone was left out: pay them in the regular batch,
   or have the owner add the account and regenerate.
2. The user uploads the file in the bank's site. Compare the bank's preview (count, total, debit
   account) with the table, then the user signs.

The pension funds stay a regular batch.

A business current account at zero is not by itself a problem: many business accounts cover an
overdraft from a linked deposit automatically. Mention a negative balance; do not move money to
cover it unless the user asks.

## 5. Bituach Leumi (every month)

Form 102 has already been filed (by the payroll provider, or through the report in the run's files),
so use the payment-only form, not the one that files the report again:

`https://b2b.btl.gov.il/BTL.ILG.Payments/ChovDochMaasikInfo.aspx` (תשלום דוח או חוב)

1. לתשלום באמצעות האתר → privacy confirmation → "תשלום עבור דו"ח שנרשם בביטוח לאומי" (payment for a
   registered report).
2. מס' תיק מעסיק: the 11-digit file number. מזהה מעסיק: this year's employer id. סוג אוכלוסיה: תושבי
   ישראל. תקופה: the payroll month. סכום: the Bituach Leumi amount from the table, whole shekels.
3. Choose bank transfer → terms → the user presses "ביצוע תשלום".
4. On the gov.il voucher page choose "תשלום בבנק", give the business's email and phone (an inbox
   that Accounter's email ingestion reads works well: the receipt lands in the books), accept the
   terms, pick Bank Hapoalim (the logo with the red diamond) → business customers (כניסה ללקוחות
   עסקיים).
5. At the bank, **check that the line "התשלום יתבצע בחיוב חשבון" names the business account** → המשך
   → the user signs.
6. The success page links to the Form 102 payment confirmation in a new tab. Its print button opens
   a print dialog: the user presses it, not the agent.

## 6. Income-tax withholding (when due)

Small employers often report and pay income-tax withholding every two months, with the even month's
salaries; the payroll provider says when it is due. Pay the income-tax amount from the table to the
withholding file through the Tax Authority's online payment on gov.il, with the same rules: the user
signs, check the debit account. This skill does not walk through those screens yet; record them in
your personal layer after the first run, and contribute the generic part back here.

## 7. Close the month

- **A.** Once the bank transactions are in Accounter and attached to the month's salary charge, read
  the charge's `payrollReconciliation` (on `SalaryCharge`): each employee's net against the transfer
  to them, and fund, Bituach Leumi and tax totals against the payments. Explain every line in
  `mismatches`. Authorities are often paid from another charge, so their lines may show unpaid.
- **B.** Reply in the month's payroll thread with the pension batch PDF (העברות במקבץ ש"ח → the
  batch → הצג PDF) as the confirmation of payment to the pension funds (אישור תשלום לקופות הגמל),
  plus any open questions from the reconciliation. Create it as a draft; the user sends it. Record
  the month's salary records on the salary charge (`insertOrUpdateSalaryRecords`; the spreadsheet
  import `insertSalaryRecordsFromFile` still works but is deprecated). Moving payroll into Accounter
  replaces this step.

## Watch for

- The bank's beneficiary list, not the payslip, is the source of truth for employees' accounts:
  payslips often leave the bank fields blank or show an old account. Raise a mismatch with the
  payroll provider; do not change a beneficiary yourself.
- An amount that does not reconcile is a question for the payroll provider, not something to round
  away.
- Payroll data is personal. Do not paste payslips, ids or salaries into anything shared beyond the
  owner and the payroll provider, and keep names, amounts, ids and account numbers out of anything
  public, including this file.
