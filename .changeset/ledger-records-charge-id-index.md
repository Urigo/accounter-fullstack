---
---

Index `ledger_records` by `charge_id`. Reading ledger records by charge (the ledger loader, balance
cancellation, unbalanced businesses, the charges list and similar charges) no longer scans the whole
table. The migration builds the index concurrently, so it does not block writes.
