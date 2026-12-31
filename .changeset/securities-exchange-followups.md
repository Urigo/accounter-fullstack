---
'@accounter/server': patch
'@accounter/client': patch
---

Securities follow-ups to the fund series exchange and the same-day reversed buy:

- The cost of a holding (`SecurityPosition.costBasis`) takes the lots a fund series exchange
  brought over from the old series, so a new series shows the original purchase cost rather than
  units of unknown cost. The security page and the holdings table now say how many units have no
  known cost, instead of showing them as costing nothing.
- A cash-less unit removal from a new series is costed, and checked by the ledger, at the old
  series' lots.
- The securities semi-annual report and split detection leave out an unflagged sale that undoes a
  buy of the same day, with that buy, as the FIFO cost basis already does.
