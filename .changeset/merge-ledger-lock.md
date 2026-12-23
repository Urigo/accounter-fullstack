---
'@accounter/server': patch
---

A merge of charges or of businesses can no longer change a locked ledger record (one dated on or
before the ledger lock date, or flagged as locked). Merging away a charge or a business that has
such records is refused, and the message names the direction that works: keep it as the base charge
or the target business. Unlocked records can still be merged into a charge that has locked
records. `mergeBusinesses` is now one transaction with an audit log entry, so a
merge that fails changes nothing.
