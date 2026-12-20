---
'@accounter/server': patch
---

Close the ledger lock race (#5742, bug 6): every ledger write now locks the owner's admin-context row (`FOR SHARE`) first and checks dates against the lock date read there inside its own transaction, instead of the date cached for the request. A regeneration or first-ledger store already running when `lockLedgerRecords` is applied either commits first (and its records are flagged by the lock) or waits for the lock and is refused with `LedgerLockError`; a write can no longer commit locked-period records unflagged. Charge deletion and merge transactions take the same admin-row lock first so the lock order stays consistent.
