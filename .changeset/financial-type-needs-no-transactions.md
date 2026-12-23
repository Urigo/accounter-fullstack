---
'@accounter/server': patch
---

A charge that holds bank transactions can no longer be given the FINANCIAL type, which is for
accounting-only charges (revaluation, depreciation, reserves, a balance): it hid what the charge was
missing and left it without a ledger. A fees-only charge already stored that way is offered the
one-click general fees fix, and the guidance AI assistants read no longer points them at the type.
