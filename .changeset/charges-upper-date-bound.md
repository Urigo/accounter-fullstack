---
'@accounter/server': patch
---

The charges list now drops charges dated after an upper date bound (`toDate`, `toAnyDate`) before
it aggregates them, when the bound is more than six months back. A VAT report for an older month,
and an All Charges or business page range that ends in the past, no longer aggregates every charge
since that month. Results are unchanged.
