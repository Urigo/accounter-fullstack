---
'@accounter/server': patch
---

A ledger write reads the ledger lock date inside its own transaction, with the business's
admin-context row share-locked, instead of using the date the request read when it began. A write
and a lock move now take turns: a write that began before the year was locked is refused, and a lock
that starts during a write waits for it and then marks what it wrote.
