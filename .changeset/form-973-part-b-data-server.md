---
'@accounter/server': minor
---

Form 973 Part B in the `report973` query (technological enterprises): `Report973.partB` returns the
open cells of rows 10 to 17, the grid they sit in (the columns each row leaves open, so a client
crosses out the rest) and the eligibility tests with their statuses. Revenue and R&D of Y-4 to Y
come from the books' profit and loss (a year before the first ledger record is blank, never 0), the
headcount from the same salary rows as Part E row 31, and the R&D employees from the new worker
flag `rndEmployee` (`updateWorker`); with no flag stated and the salary booked under an R&D sort
code every employee counts. Field 4 of Part A now comes from the new `vcInvestmentYear` of the admin
business (`updateAdminBusiness`). New rules `973.partB.rdEmployeesDerived`,
`973.partB.rdEmployeesUnstated` and `973.partB.rdSalaryMismatch`.
