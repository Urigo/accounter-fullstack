---
'@accounter/client': patch
'@accounter/server': patch
---

The manual automations now merge equal Payoneer withdrawals with their bank deposits. When several
withdrawals of one amount, on one day, arrived as deposits of one amount, on one day, nothing tells
which deposit is which, and the books are the same either way. They are paired in the order of their
references, and a note of the step says so. When their bank fees all landed on one deposit, each
deposit gets one first. Transfers that differ in anything the books record are still left for a
person to merge.
