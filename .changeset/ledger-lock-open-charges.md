---
'@accounter/server': minor
'@accounter/client': patch
'@accounter/mcp-server': patch
---

A charge with ledger records frozen by the ledger lock is no longer closed. Regenerating its ledger
keeps the frozen records and posts what changed as new records dated the day after the lock date: a
reversal of each frozen record the generation no longer produces, and each record no frozen one
books. Ledger validation and `chargesWithLedgerChanges` report such a charge as DIFF when a
regeneration would post a correction, and the charge view offers Regenerate for it.
