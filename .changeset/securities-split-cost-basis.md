---
'@accounter/server': patch
---

A forward split that Bank Hapoalim books as an unpaired transfer in of the new units, at price 0
under corporate events, now spreads the cost of the existing lots over the new units instead of
adding units of unknown cost. Each lot keeps its purchase, its acquisition date and its place in
FIFO order, so a sale after a split is costed at the post-split unit cost. A consolidation debit
that leaves a whole fraction of the holding is treated as a reverse split, the same way. A transfer
in that does not meet every condition is still taken for units of unknown cost.
