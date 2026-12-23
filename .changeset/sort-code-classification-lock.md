---
'@accounter/server': patch
---

`updateSortCode` no longer changes the figures of a locked year silently. A change of a sort code's
tax treatment or default IRS code is refused (`LEDGER_LOCK_CLASSIFICATION_ERROR`) when ledger
records dated on or before the ledger lock date post to an entity of that sort code; to make it,
reopen the ledger with `unlockLedger`, change the sort code and lock again. A change that goes
through is written to the audit log (`SORT_CODE_CLASSIFICATION_CHANGED`, with the old and the new
value). Renaming a sort code is unaffected. The mutation is closed to AI agents.
