---
'@accounter/server': patch
---

Enforce the ledger lock when merging businesses (#5742, bug 2): `mergeBusinesses` checks the
owner's ledger lock against every ledger record naming the target or merged businesses and
refuses with `LedgerLockError` before rewriting any entity, so a merge cannot change a locked
year's trial balance or form 6111. Added helper tests for no lock, open-period records, boundary
dates and flagged records.
