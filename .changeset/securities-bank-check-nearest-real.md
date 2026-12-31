---
'@accounter/server': patch
---

When the real profit/loss of a securities disposal still disagrees with the bank's, the error now
shows the reading with the commissions in the cost that comes nearest the bank's figure. Before, on
a bond whose rate rose, it could show 0 where the reading that nearly matched was the commissions.
