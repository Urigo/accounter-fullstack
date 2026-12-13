---
'@accounter/client': patch
'@accounter/server': patch
---

The business Ledger tab now reads `ledgerRecordsByFilters` instead of
`ledgerRecordsByFinancialEntity`. It also lists the records where the business sits in the second
credit account (`credit_entity2`), which the old query never matched, and is scoped to the
businesses in the active read scope. The tab is now capped at 10,000 records, listed oldest first,
and a notice says so when the list stops at that cap (newer records may be missing).
`ledgerRecordsByFinancialEntity` is deprecated in favour of `ledgerRecordsByFilters`; its behaviour
is unchanged.
