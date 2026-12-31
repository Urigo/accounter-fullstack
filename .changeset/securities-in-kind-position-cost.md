---
'@accounter/server': minor
'@accounter/client': patch
---

Securities: a holding now reports what the units it holds cost (`SecurityPosition.costBasis`),
first in, first out over the security's whole history, the same figure the ledger and capital
gains use. It counts a dividend in kind at its gross value, which `totalBought` and `averageCost`
(both "paid for" figures, now described as such) leave out. A sale the bank books, unflagged, on
the same day as a buy of exactly its units and amount is now paired with that buy before FIFO, so
the lots left are the buys that were not reversed and the reversing sale gains nothing. The
security page and the holdings table show the new cost as "Cost of holding".
