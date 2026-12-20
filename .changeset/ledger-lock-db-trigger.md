---
'@accounter-helper/migrations': patch
---

Add a database-level guard for the ledger lock (#5742, bug 5): `ledger_records` now has a `BEFORE INSERT OR UPDATE OR DELETE` trigger (`enforce_ledger_records_lock`) that refuses, even for raw SQL, inserting records on or before the owner's lock date, changing or deleting flagged records, or changing/deleting records dated in the locked period. The lock's own flag-only `SET locked = TRUE` is allowed; reopening the ledger allows new writes again while flagged rows stay immutable. Migration test covers insert/update/delete, flag-only locking, moving records into the period and reopening.
