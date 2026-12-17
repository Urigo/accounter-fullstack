---
'@accounter/server': minor
'@accounter/client': minor
---

Vacation and sick days get one meaning per column, and the vacation reserve is rebuilt on them.

- `salaries` records days taken (`vacation_days_taken`, `sickness_days_taken`), days accrued
  (`vacation_days_accrued`, renamed from `added_vacation_days`, and `sickness_days_accrued`), days
  redeemed for pay (`vacation_days_redeemed`) and the true month-end balance, plus the `source` of
  the record (import, payroll engine or manual). The migration turns imported rows' "minus the days
  taken" into days taken, keeps the balances the payroll engine wrote, and records an audit entry
  for every positive value it could not classify.
- Opening balances per employee (`employee_leave_balances`, `setEmployeeLeaveBalance`,
  `deleteEmployeeLeaveBalance`), entered on the worker page's new Leave balances tab.
- The payroll engine and the vacation reserve walk the balance forward from the latest known one
  (a recorded balance, an opening balance or the start of work), with the statutory accrual for the
  employee's seniority, job share and week. An imported month with no leave no longer reads as a
  balance of 0.
- The reserve values each employee's balance at a full-time day's wage (21.67 working days a month
  for a 5-day week, 25 for a 6-day week), floors a negative balance at 0, and fails with one error
  naming every employee whose balance cannot be known. `vacationReserveSchedule(year)` shows the
  calculation line by line. The provision does not include the employer's costs on vacation pay.
- The salary record form has separate fields for days accrued, taken, redeemed and the month-end
  balance. `addedVacationDays` is deprecated in favour of `vacationDaysAccrued`.
