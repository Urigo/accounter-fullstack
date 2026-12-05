---
'@accounter/server': minor
'@accounter/client': minor
---

All Charges can filter by missing info. `ChargeFilter.missingInfo` takes `MissingChargeInfo` reasons
and keeps the charges missing any of them, computed in SQL by the same rules as `validationData`, so
the filter works with paging and every other filter. The filter dialog's completeness section has a
"Missing info" toggle per reason, with a chip for each selected one.
