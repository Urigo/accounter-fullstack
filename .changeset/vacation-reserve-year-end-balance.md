---
'@accounter/server': patch
---

Fix the overstated vacation reserve. For each employee active at year-end it is now the December
payslip's vacation balance × daily wage, instead of the sum of every month's balance plus the
statutory entitlement. A part-timer's day is valued at a full day's wage, since the balance already
accrues by job percentage; an hourly employee's pay is averaged over the year's last three months.
An active employee with no December payslip, balance or pay stops the calculation with one error
that lists them all. The ledger entry now books a decrease as Dr reserve / Cr expense, and books
nothing when the reserve is unchanged.
