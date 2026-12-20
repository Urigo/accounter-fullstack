---
'@accounter/server': minor
'@accounter/client': minor
'@accounter/mcp-server': patch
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
  employee's seniority, job share and week. A monthly employee's start month accrues only its
  employed part, to the half day. An imported month with no leave no longer reads as a balance
  of 0.
- The reserve values each employee's balance at a full-time day's wage, checked against their
  December salary record (an active employee without one stops the reserve). Monthly staff are
  valued at their regular pay (the employment terms when December is prorated or unpaid), over
  21.67 working days a month for a 5-day week or 25 for a 6-day week; hourly staff at the higher of
  their 3-month and 12-month average hourly pay, times a full day. A business can set the two
  divisors in its admin context (`vacationReserveDivisorFiveDayWeek`,
  `vacationReserveDivisorSixDayWeek`), and can turn on the employer's costs on that pay (Bituach
  Leumi, pension, severance under section 14, training fund) with
  `vacationReserveIncludeEmployerCosts`: derived from each employee's December record, or a flat
  `vacationReserveEmployerCostRate`. They are off by default, so the reserve stays the vacation pay
  alone, as before. A negative balance is floored
  at 0, and one error names every employee whose provision cannot be calculated.
  `vacationReserveSchedule(year)` shows the calculation line by line.
- The salary record form has separate fields for days accrued, taken, redeemed and the month-end
  balance. `addedVacationDays` is deprecated in favour of `vacationDaysAccrued`.
