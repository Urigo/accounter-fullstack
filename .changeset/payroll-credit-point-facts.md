---
'@accounter/israeli-payroll': minor
'@accounter/server': patch
'@accounter/client': patch
---

More credit points from Form 101. `Form101Facts` takes `combatReserveDaysPreviousYear`, the days of
reserve duty as a combat soldier in the previous tax year, and gives the points of section 39ב: the
2026-2027 table, and the permanent one from 2028 (`combatReservistPoints`).

Two rules now follow section 40(ב) more closely. The extra point of a single or sole parent needs a
child who lives with them. The point for sharing the cost of children (`childMaintenanceShare`)
needs a child who lives with the other parent, and is not added to the extra point.

In the app, an employee's tax profile records a sole parent, the share in the cost of children who
live with the other parent, and combat reserve days, for the payslip and Form 101. Alimony gives its
point only to an employee who is married now, as section 40א says, and the payslip says so when it
does not. An Israeli employee's ID number must pass its check digit.
