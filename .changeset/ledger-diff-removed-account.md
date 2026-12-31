---
'@accounter/client': patch
---

Charges screen, ledger diff: when generating the ledger again would remove a record's debit or
credit account, the account cell now strikes the current account through and marks it as removed.
It used to show the account unmarked on a row highlighted as changed.
