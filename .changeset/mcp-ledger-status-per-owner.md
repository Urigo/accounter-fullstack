---
'@accounter/mcp-server': patch
---

`accounter_get_charges` reads each charge in its owner's context when more than one business is in
scope, so a charge of a non-primary business no longer reports no ledger records and an INVALID
ledger regardless of its real state. `accounter_regenerate_ledger` reports the ledger status the UI
shows as the verdict (with `needsAttention`), and drops `isValid` and `unbalancedEntities`, which
read as a verdict but were not one.
