---
'@accounter/server': patch
---

The ledger of a salary charge no longer fails over differences that are expected:

- The shekel or two between the Bituach Leumi payment and the salary records, which is rounding, is
  booked to the balance cancellation tax category.
- A voluntary deduction (an advance repaid) is held back from the salary batch, and the employee
  stays open by it.
- A net below zero (a month on unpaid leave whose pension deposits went on) is what the employee
  owes. Nothing is transferred for it, also in the payroll check of the charge.
