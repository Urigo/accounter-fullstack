---
'@accounter/server': patch
---

`createFinancialAccount` writes the account, its bank details and its tax categories in one
transaction, so a failure no longer leaves a half-made account behind.
