---
'@accounter/server': minor
'@accounter/client': minor
---

Locking a year (annual audit, step 8) first checks every charge dated up to the lock date and
refuses while one has no ledger, a ledger that differs from what it would generate now, or a
generation that fails. The step lists those charges; a written reason locks anyway and is logged.
