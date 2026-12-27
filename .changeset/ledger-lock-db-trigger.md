---
'@accounter/server': patch
---

The database itself now refuses a change to, or the deletion of, a ledger record that the ledger
lock has marked as locked, so a write that does not go through the server (plain SQL, a script)
cannot alter reported records either.
