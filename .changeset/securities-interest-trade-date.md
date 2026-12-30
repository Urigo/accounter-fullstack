---
'@accounter/server': patch
---

Foreign securities ledger: an interest payment is booked on its trade date, as a dividend is, rather
than its payment date. The payment date is when the bank posted the row, which for a corrected
payment can be months after the day the interest is for.
