---
'@accounter/server': patch
---

AI agents cannot read the notes and comments in payroll records on any path. The owner, the
accountant and the employees write them to one another, and an agent would read them as if they were
instructions.

The queries about workers and payroll runs were closed to agents for that reason, but others lead to
the same records: `payrollPreview`, `payrollAudit`, `pensionOverview`, the payroll run of a salary
charge, and what a mutation such as `updateWorker` returns. An agent's operation that selects one of
these fields is now refused before anything runs, and schema search does not offer them. Names,
dates and amounts stay open, and people read the notes as before.

An agent can no longer read a note and send it back, so `addEmployeeTerms`, `addEmployeeFundAccount`
and `addEmployeeTaxProfile` keep the notes that a new version of the same month leaves out, whoever
sends it. They used to clear them. `null` still does.
