---
'@accounter/server': patch
---

The check of a securities sale or redemption against the bank's own profit/loss report no longer
marks a correct ledger invalid in two cases:

- A bond with a purchase commission: the bank adds that commission to the cost, so it is part of
  the linkage, and the real profit/loss is the commissions. The check now accepts that reading,
  besides the ones it accepted before.
- A sale out of lots bought both above and below the sale rate: the bank works out the linkage and
  the real profit/loss lot by lot and adds them up. The check now accepts that too.

The ledger entries do not change. When a figure still disagrees, the error shows our figure both
with and without the commissions.
