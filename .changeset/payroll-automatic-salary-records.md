---
'@accounter/server': patch
'@accounter/client': patch
---

A salary charge with no salary records gets its month's payroll automatically when that payroll
pays exactly what the charge paid: generating the charge's ledger finalizes the month's approved
run onto it, or a run Accounter calculates for it. When they differ, nothing is written and the
charge page shows the calculated payroll against the payments. The payroll check now matches
salary and funds batch transfers, leaves bank fees out, allows a shekel of rounding per employee
on totals, and understands income tax paid every two months, in the check and in the salary
ledger.
