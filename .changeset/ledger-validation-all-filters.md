---
'@accounter/server': patch
---

Ledger validation (`chargesWithLedgerChanges`) now applies every charge filter, as All Charges does.
It used to ignore the charge type filter, exclusions, free text and others, so charges of a type
that was filtered out still showed up.
