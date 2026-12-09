---
'@accounter/server': patch
---

Ledger validation (`chargesWithLedgerChanges`) no longer leaves out year-end financial charges
(revaluation, tax expenses, depreciation, reserves, bank deposits) when a ledger lock is set. The
lock used to be applied as a `fromDate` filter, which reads only document, transaction and
securities dates, so a charge dated only by its ledger records never reached the check. It now
bounds `fromAnyDate`, which counts ledger dates, and charges that reach back past the lock are still
skipped by the per-charge lock check.
