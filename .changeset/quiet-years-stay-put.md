---
'@accounter/server': patch
'@accounter/client': patch
---

Refuse a change of a business setting that would recompute locked years, and log every settings
change. While a ledger lock is set, the tax category of fines, untaxable gifts, salary excess
expenses, donations, dividends, foreign and local development, the salary categories form 973 reads
(salary, imputed benefits, social security, training fund, pension fund, compensation fund and
recovery reserve expenses), and the securities categories the reports read cannot be changed, set
for the first time or cleared when the old or the new category has ledger records in the locked
period. The refusal names every such setting of the request. Tax category ids are compared and
stored in lowercase, so an id sent in uppercase is checked like any other. Every change of
`updateAdminContext` and `updateSecuritiesContext` is written to the audit log with the values
before and after.
