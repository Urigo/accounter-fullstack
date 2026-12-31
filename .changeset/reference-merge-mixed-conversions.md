---
'@accounter/server': patch
---

The "Merge charges by reference" automation no longer merges two conversions that share a bank
reference when the merged charge could not book as one conversion, such as a USD to EUR conversion
and an EUR to ILS conversion on the same day. Such a merge left the charge with an invalid ledger,
and splitting it by hand did not last past the next run. The legs of one conversion booked as
separate charges still merge.
