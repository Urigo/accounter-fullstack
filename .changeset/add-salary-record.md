---
'@accounter/server': patch
'@accounter/client': patch
---

"Add salary record" on the Salaries page works again. A new record that did not give a job percentage
was always refused by the database, and the form had no field for it. Such a record now counts as a
full-time job (100%), for `insertSalaryRecords` and `insertOrUpdateSalaryRecords` too.

The salary record form has the job percentage, the hours worked and the hourly rate, so the month of
a part-time worker, or of one paid by the hour, can be entered and corrected. `Salary` has these
three fields (`jobPercentage`, `hours`, `hourlyRate`), and `updateSalaryRecord` takes
`jobPercentage`.

A month with no pay can be added. The form ignored a direct payment of 0 without saying so.
