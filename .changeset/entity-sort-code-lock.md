---
'@accounter/server': patch
---

Moving a business or tax category to another sort code (`updateBusiness`, `batchUpdateBusinesses`,
`updateTaxCategory`) is now refused when ledger records on or before the ledger lock date post to
it, because the reports of every year read the entity's current sort code. The refusal
(`LEDGER_LOCK_CLASSIFICATION_ERROR`) names the entity, the lock date and the date to reopen the
ledger to; `batchUpdateBusinesses` refuses the whole batch before writing anything and names every
business in the way. A move that goes through is written to the audit log
(`FINANCIAL_ENTITY_CLASSIFICATION_CHANGED`).
