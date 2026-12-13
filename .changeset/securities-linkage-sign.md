---
'@accounter/server': patch
---

A foreign-currency securities sale or redemption no longer gets a false ledger error saying the
bank's linkage disagrees with its FIFO lots. The bank reports its linkage with the same sign as the
exchange-rate profit/loss (its real profit/loss is its nominal one less the linkage), and the check
now compares it that way.
