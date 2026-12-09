---
'@accounter/client': patch
---

All Charges: every control of a charge row (select, expand, accountant status, actions menu) now
sits in one cluster at the row's start, instead of split between both ends of the row, so working
down the list no longer crosses the table on every row. The expand toggle is a compact chevron and
a single button with an accessible label (it was a button nested in a button).
