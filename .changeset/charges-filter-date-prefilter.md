---
'@accounter/server': patch
---

The charges query skips charges with no date on or after the lower date bound before it adds up
their transactions, documents and ledger, and the charge and transaction suggestions read only the
suggestion data of businesses instead of every business.
