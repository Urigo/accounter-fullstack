---
'@accounter/server': patch
---

Forms 106 and 126 now warn when a worker has salary records in months with no finalized payroll
run (a transition year, with early months imported or entered as salary records): the warning names
the worker and the months, and says the form covers only the payroll-run months. The warning is the
new `warnings` field of `PayrollFormFile`.
