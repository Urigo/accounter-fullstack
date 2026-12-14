---
'@accounter/server': patch
'@accounter/client': patch
---

Payroll cases found reviewing a year of payslips against salary records:

- Salary records hold reserve duty pay (תגמולי מילואים), part of the gross and the salary expense,
  and voluntary deductions (ניכויי רשות, e.g. an advance repaid), which the payroll check subtracts
  from the expected transfer. Finalized payroll runs fill both instead of folding reserve duty into
  the base salary or warning about the deductions.
- The payroll audit flags a month whose salary records repeat the previous month's field for field.
- A salary charge suggests only the expenses it can have refunded: of employees it paid beyond their
  net, no larger than that extra, and from the year before the salary's month.
