---
'@accounter/server': patch
'@accounter/client': patch
---

- The manual automation no longer leaves a charge alone only because one of its dates is on or before
  the ledger lock. Merging own-account transfers, invoice payments and dividend corrections now asks
  whether a charge that would be merged away or deleted holds a locked ledger record, the same rule
  a merge by hand follows. Locked records themselves still never move or change.
- When one of the two charges of an own-account transfer has locked records, that charge is the one
  kept. If the other one has a description or tags, which the merge would delete, the transfer is
  reported and left to a person.
