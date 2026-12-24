---
'@accounter/server': patch
---

The merge-by-reference automation now merges a securities commission the bank charged in the trade's
currency into its trade. The import files such a commission as a fee in a conversion charge, and
conversions were never merged with other charges.
