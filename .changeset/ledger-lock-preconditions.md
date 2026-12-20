---
'@accounter/server': patch
---

Refuse `lockLedgerRecords` until the period being locked is ready (#5742, bug 7): every charge with
a date on or before the lock date (including a charge spanning the lock) must have a stored ledger
matching a fresh generation. A charge without a stored ledger, with pending ledger changes or with
an invalid ledger refuses the lock with a clear `GraphQLError` listing the charges (code
`LEDGER_LOCK_PRECONDITION_FAILED`), instead of letting annual audit step 8 close an inconsistent
period.
