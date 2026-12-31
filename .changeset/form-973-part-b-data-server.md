---
'@accounter/server': minor
---

Form 973 Part B in the `report973` query (technological enterprises): `Report973.partB` returns the
open cells of rows 10 to 17, the grid they sit in (the columns each row leaves open and the id of
each cell, so a client crosses out the rest) and the eligibility tests with their statuses. Revenue
and R&D of Y-4 to Y come from the books' profit and loss, read from the owner's ledger on its own
(so also when the tax computation is skipped or fails; if the ledger cannot be read the new warning
`973.partB.booksFailed` says so). The books cover the years from the admin context's
`initialAccounterYear` on (without it, from the first year with a profit-and-loss record); an
earlier year is blank, never 0. The headcount comes from the same salary rows as Part E row 31, and
the R&D employees from the new worker flag `rndEmployee` (`updateWorker`); with no flag stated and
the whole gross salary of the year's salary charges booked under R&D sort codes, every employee
counts (a split salary is not read as R&D, and reclassification charges outside the salary charges
are not seen). Field 4 of Part A now comes from the new `vcInvestmentYear` of the admin business
(`updateAdminBusiness`). New rules `973.partB.rdEmployeesDerived`, `973.partB.rdEmployeesUnstated`,
`973.partB.rdEmployeesPartlyStated`, `973.partB.rdSalaryMismatch` and `973.partB.partialYear`.
