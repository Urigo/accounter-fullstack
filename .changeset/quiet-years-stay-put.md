---
'@accounter/server': patch
'@accounter/client': patch
---

Refuse a change of a business setting that would recompute locked years, and log every settings
change. While a ledger lock is set, the tax category of fines, untaxable gifts, salary excess
expenses, donations, dividends, foreign and local development, and the securities categories the tax
computation reads cannot be changed, set for the first time or cleared when the old or the new
category has ledger records in the locked period. Every change of `updateAdminContext` and
`updateSecuritiesContext` is written to the audit log with the values before and after.
