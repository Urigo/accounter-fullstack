---
'@accounter/client': patch
'@accounter/server': patch
---

The business Ledger tab now reads `ledgerRecordsByFilters` instead of `ledgerRecordsByFinancialEntity`.
It also lists the records where the business sits in the second credit account (`credit_entity2`),
which the old query never matched, scopes them to the admin business, and says so when the list
stops at its 10,000-record limit. `ledgerRecordsByFinancialEntity` is deprecated in favour of
`ledgerRecordsByFilters`; its behaviour is unchanged.
