---
'@accounter/israeli-payroll-forms': minor
'@accounter/server': patch
---

Form 106 for tax year 2026 and later has the lines of the Tax Authority's edition of 12.2026:

- A new line 8, income that is exempt under section 2(2) for a new immigrant or a veteran returning
  resident (`payments.exemptSection2_2`). The lines after it move down by one.
- The number of reserve-duty days in the year before (`deductions.reserveDaysPreviousYear`).
  Accounter takes it from the year's tax profile.
- Line 1.9 is marked as included in line 1, and there is no line for the recuperation day any more.

Statements of 2025 and earlier stay as they were. An amount that the form of the year has no line for
is refused. `form106PaymentLines(taxYear)` and `form106DeductionLines(taxYear)` replace
`FORM_106_PAYMENT_LINES` and `FORM_106_DEDUCTION_LINES`.

On all the forms, a section's heading stays on the page that its table starts on.
