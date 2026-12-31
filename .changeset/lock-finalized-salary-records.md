---
'@accounter/server': patch
---

Salary records of a month whose payroll run is finalized are now locked. `updateSalaryRecord`,
`insertSalaryRecords`, `insertOrUpdateSalaryRecords` and the deprecated `insertSalaryRecordsFromFile`
refuse a change to such a month with an error that names the month and says the payroll run is
finalized (code `SALARY_MONTH_FINALIZED`), so the ledger can no longer drift from the payslips and
Forms 106 and 126. The file import refuses the whole file. Months with no run, or a run that is not
finalized yet, are edited as before, and finalizing a run still writes its records.
