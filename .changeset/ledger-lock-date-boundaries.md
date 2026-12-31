---
'@accounter/server': patch
---

Close #5742's date-boundary nit: business-trip expense mutations and shareholder T&S credit
compare dates `<=` the ledger lock rather than `<`, so a date equal to the lock date is refused
upfront instead of relying on the ledger writers to reject it.
