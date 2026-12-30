---
'@accounter/client': patch
---

The Salaries section of a charge shows a payroll that was just attached to it, without a reload.

Storing the ledger of a salary charge attaches the month's payroll to it, when that payroll pays
exactly what the charge paid. The section has two parts that are read separately, the payroll and
the table of employees, and one of them (or both) could go on saying that there are no salary
records. That happened after regenerating the ledger, and when a charge with no ledger was opened for
the first time.

Now the whole section is read again, in one request, when its two parts do not fit together or the
payroll was read before the ledger was generated. Nothing more is asked for when no payroll was
attached.
