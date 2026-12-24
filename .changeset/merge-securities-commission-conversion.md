---
'@accounter/server': patch
---

The merge-by-reference automation now merges a securities commission the bank charged in the trade's
currency into its trade. The import files such a commission as a fee in a conversion charge, and
conversions were never merged with other charges.

A commission charged in ILS on a securities payment now merges into that payment when the same
security was also sold that day: a sale and a purchase or payment are no longer grouped together
through the security's number.
