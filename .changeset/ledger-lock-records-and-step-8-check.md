---
'@accounter/server': minor
'@accounter/client': minor
---

The ledger lock freezes ledger records, not whole charges: a charge that spans the lock date keeps
its locked records and still regenerates the open ones, and its status goes by the open period.
Locking a year (annual audit, step 8) first checks every charge dated up to the lock date and
refuses while one has no ledger, a ledger that differs from what it would generate now, or a
generation that fails. The step lists those charges; a written reason locks anyway and is logged.
