---
'@accounter/server': patch
---

A change of a tax category's `taxExcluded` flag (`updateTaxCategory`) is now refused
(`LEDGER_LOCK_CLASSIFICATION_ERROR`) when the category's sort code has a tax treatment and ledger
records on or before the ledger lock date post to the category, because the tax computation of
every year reads the current flag. Under a sort code with no tax treatment nothing reads the flag,
and the change goes through. Every change of the flag is written to the audit log. The two writes
of `updateTaxCategory` are now one transaction.
