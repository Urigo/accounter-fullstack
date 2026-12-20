---
'@accounter/server': patch
---

Enforce the ledger lock when merging charges (#5742, bug 1): `LedgerProvider.replaceLedgerRecordsChargeId` now locks and checks the moved ledger records inside the merge transaction, refusing with `LedgerLockError` when any record is flagged locked or dated on or before its owner's ledger lock, and clears the provider cache only after the write. A bank-fee/transfer auto-merge can no longer move locked-year records into an open charge.
