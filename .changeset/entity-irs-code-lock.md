---
'@accounter/server': patch
---

A change of a business's or a tax category's own IRS code (`updateBusiness`,
`batchUpdateBusinesses`, `updateTaxCategory`) is now refused (`LEDGER_LOCK_CLASSIFICATION_ERROR`)
when ledger records on or before the ledger lock date post to the entity and the code the reports
resolve for it (its own, or else the default of its sort code) would become another one, because
form 6111 of every year reads the current code. Giving an entity the code it already inherits, or
clearing a code equal to the default, changes no report and goes through. Every change of the code
is written to the audit log.
