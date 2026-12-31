---
'@accounter/server': patch
'@accounter/client': patch
---

The Classification screen can show only the businesses and tax categories used in a year, with the
same "used in year" picker as the tax categories and businesses screens. An entity is used in a year
when it appears in a ledger record (by invoice date), a transaction (by event date), a document (by
its date) or a misc expense (by invoice date) of that year. The year is kept in the URL, and sort
codes are listed whatever the year. `allFinancialEntities` takes the same filter as a `usedInYear`
argument.
