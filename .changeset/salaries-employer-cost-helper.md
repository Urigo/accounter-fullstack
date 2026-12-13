---
'@accounter/server': patch
---

Internal refactor, no behaviour change: the employer cost of a salary record (gross salary plus the
employer's national insurance, pension, compensations and training fund) moved out of the salary
ledger helper into a pure `salaries/helpers/employer-cost.helper`, which the ledger now uses, so
the ledger and form 973 share one definition. The same helper adds the weighted annual headcount
(`weightedHeadcount`, which skips settlement-only payslips), `employerCostTotal` (both return `null`
for a year with no salary rows) and a per-year grouping (`byYear`) over salary rows, and
`SalariesProvider.getSalaryRecordsByEmployerAndYears` loads one employer's salary rows for a set of
years. `monthsWithSalaryRecords` counts the distinct months of a year that have a salary record,
for the partial-year check of form 973 Part E. Nothing in the GraphQL schema or the generated
ledger changes.
