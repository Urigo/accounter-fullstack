---
'@accounter/server': patch
---

Add the remaining #5103 Part 1b unit test: `ledgerRecordsGenerationPartialMatchComparison`
must remove a stored ledger record when the fresh generation for the year produces none (the
ledger-less loss-year tax charge scenario), pinning the contract `storeInitialGeneratedRecords`
relies on.
